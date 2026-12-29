import {requireCp2kOccupancy} from './site-occupancy.mjs';
import {cellFromParameters} from './vasp.mjs';
import {coordinateTransform} from './geometry-edit.mjs';
import {elementStyle} from './visual/elements.mjs';
import {decimalFormatter} from './precision.mjs';
import {normalizeVelocityUnit} from './cp2k-velocity.mjs';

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

// These are whole-line file arguments. CP2K can treat an inline comment
// (and for COORD/WFN, enclosing quotes) as part of the path. For viewing
// old inputs keep the readable path, but flag that syntax before execution.
export function cp2kFileMode(section,key) {
  if (section==='TOPOLOGY' && key==='COORD_FILE' ||
      ['TOPOLOGY','REPLICA','FRAME'].includes(section) && key==='COORD_FILE_NAME' ||
      section==='DFT' && ['WFN_RESTART_FILE_NAME','RESTART_FILE_NAME'].includes(key)) return 'literal';
  if (section==='CELL' && key==='CELL_FILE_NAME') return 'cell';
}
export function cp2kFileArgument(line) {
  const value=strip(line).replace(/^\S+\s*/,'');
  return /^["']/.test(value) ? words(value)[0] : value;
}
export function cp2kFileRisk(row,section) {
  if (!row) return false;
  const mode=cp2kFileMode(section,row.key);
  return !!mode && (mode==='literal' && /^\S+\s+["']/.test(row.expanded) || strip(row.raw)!==row.raw.trim());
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
    } else if (/^&[a-z0-9_][a-z0-9_-]*$/i.test(row[0])) {
      const child={name:row[0].slice(1).toUpperCase(),args:row.slice(1),rows:[],sections:[]};
      locations?.set(child,i);
      parent.sections.push(child);stack.push(child);
    } else {
      locations?.set(row,i);
      // words() removes quotes. Remember them where dropping the quotes could
      // turn a literal prefix into a request to append to an exact file.
      if (/^FILENAME\s+["']=/i.test(text)) parent.quotedExactName=true;
      if (cp2kFileMode(parent.name,row[0].toUpperCase()) && row.length>2 && !/^\S+\s+["']/.test(text))
        row.splice(1,row.length-1,cp2kFileArgument(text));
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
function simpleFixedGroup(item) {
  // A LIST can coexist with molecule/subsystem selectors or exclusions.
  // Applying only the listed atoms would change the scope of the restraint.
  if (item.args.length || item.sections.length || repeated(item,'COMPONENTS_TO_FIX').length>1) return false;
  return item.rows.every(([key,...args])=>{
    switch (key.toUpperCase()) {
      case 'LIST': return args.length>0;
      case 'COMPONENTS_TO_FIX': return args.length===1;
      case 'EXCLUDE_MM': case 'EXCLUDE_QM': return args.length===1 && falseLogical.test(args[0]);
      case 'MM_SUBSYS': case 'PROTEIN': case 'QM_SUBSYS': return args.length===1 && /^NONE$/i.test(args[0]);
      default: return false;
    }
  });
}
function fixedRules(root,warnings) {
  const motion=section(root,'MOTION'), constraint=section(motion,'CONSTRAINT') ?? section(root,'CONSTRAINT');
  const result=[];
  for (const item of [...sections(constraint,'FIXED_ATOMS'),...sections(root,'FIXED_ATOMS')]) {
    const mode=(keyword(item,'COMPONENTS_TO_FIX')[0] || 'XYZ').toUpperCase();
    if (!/^(?:X|Y|Z|XY|XZ|YZ|XYZ)$/.test(mode)) throw Error('未识别的 COMPONENTS_TO_FIX '+mode+'。');
    if (!simpleFixedGroup(item)) {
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
    return [[name,{level:block.args[0]?.toUpperCase(),rows:block.rows,each:section(block,'EACH')?.rows ?? [],
      ...(block.quotedExactName && {quotedExactName:true})}]];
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
  const originals=new Map(),base=input.slice(0,input.lastIndexOf('/')+1);
  const expanded=await expandCp2kInput(input,read,{onFile:(path,text)=>originals.set(path.slice(base.length),text)});
  const main=originals.get(input.slice(base.length));
  const model=readCp2kInput(expanded,{allowBare:/\.inc$/i.test(input)});
  const processed=/^\s*@(SET|INCLUDE|IF)\s+/im.test(main);
  const text=processed ? expanded : main;
  sourceBySettings.set(model.settings,{name:input.split('/').at(-1),text,processed,originals});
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

// Unlike element matching on a trajectory, this must distinguish reordered
// atoms of the same kind. Keep a value snapshot across worker/structured clones.
export function cp2kCollectiveGeometry({atoms,cell,pbc}) {
  return JSON.stringify([cell,pbc,atoms.map(a=>[a.id,a.element,a.label,...a.position])]);
}

function generatorCollective(root,subsys,atoms,cell,runType,review) {
  const motions=sections(root,'MOTION'), groups=motions.flatMap(m=>sections(m,'CONSTRAINT'));
  const definitions=sections(subsys,'COLVAR'), bindings=groups.flatMap(g=>sections(g,'COLLECTIVE'));
  if (!definitions.length && !bindings.length) return {};
  const manual={reviewCollective:true},group=groups[0],force=section(root,'FORCE_EVAL');
  const coord=section(subsys,'COORD'),box=section(subsys,'CELL');
  // CP2K indexes COLVAR in definition order. Restore the generator's one-to-one
  // layout only, never a subset of a custom or externally mapped constraint set.
  if (review || !['MD','GEO_OPT','CELL_OPT'].includes(runType) || motions.length!==1 ||
      section(force,'SUBSYS')!==subsys || repeated(force,'METHOD').length>1 ||
      !/^(?:QS|QUICKSTEP)$/i.test(keyword(force,'METHOD').join(' ')) ||
      groups.length!==1 || definitions.length!==bindings.length || !atoms.length || !cell?.cell ||
      section(root,'EXT_RESTART') || section(subsys,'TOPOLOGY') || section(motions[0],'PINT') ||
      section(motions[0],'FREE_ENERGY') || sections(subsys,'COORD').length!==1 ||
      coord.args.length || coord.sections.length || repeated(coord,'UNIT').length>1 ||
      repeated(coord,'SCALED').length || coord.rows.some(row=>row[0].toUpperCase()!=='UNIT' && row.length!==4) ||
      sections(subsys,'CELL').length!==1 || extraRows(box,['A','B','C','ABC','PERIODIC','ALPHA_BETA_GAMMA']) ||
      group.args.length || group.rows.length ||
      group.sections.some(node=>!['FIXED_ATOMS','COLLECTIVE'].includes(node.name))) return manual;
  const items=[];
  for (const [i,definition] of definitions.entries()) {
    const variable=definition.sections[0],binding=bindings[i],restraint=binding.sections[0];
    if (definition.args.length || definition.rows.length || definition.sections.length!==1 ||
        variable.args.length || variable.sections.length || variable.rows.length!==1 ||
        binding.args.length || extraRows(binding,['COLVAR','TARGET','INTERMOLECULAR']) ||
        keyword(binding,'COLVAR').join(' ')!==String(i+1) ||
        !trueLogical.test(keyword(binding,'INTERMOLECULAR').join(' ')) ||
        binding.sections.length>1 || restraint && (restraint.name!=='RESTRAINT' ||
          restraint.args.length || restraint.sections.length || restraint.rows.length!==1)) return manual;
    const ids=keyword(variable,'ATOMS'),value=num(keyword(binding,'TARGET').join(' '));
    const spring=restraint ? num(keyword(restraint,'K').join(' ')) : '';
    if (!ids.length || ids.some(id=>!/^\d+$/.test(id)) || !Number.isFinite(value) ||
        restraint && !(Number.isFinite(spring) && spring>0)) return manual;
    // TARGET is in internal units. Find the shortest form value that writes
    // back to exactly this 13-significant-digit target, including ±π at 180°.
    const factor=variable.name==='DISTANCE' ? 1/bohr : Math.PI/180;
    let target;
    for (let digits=1;digits<=17;digits++) {
      const candidate=Number((value/factor).toPrecision(digits));
      if (Number((candidate*factor).toPrecision(13))===value) {target=candidate;break;}
    }
    if (target===undefined) return manual;
    items.push({type:variable.name,indices:ids.map(id=>Number(id)-1),target,spring});
  }
  return {collective:{items,geometry:cp2kCollectiveGeometry({atoms,cell:cell.cell,pbc:cell.pbc})}};
}

function generatorDispersion(xc,functional) {
  const groups=sections(xc,'VDW_POTENTIAL'), group=groups[0];
  if (!group) return {};
  const pairs=sections(group,'PAIR_POTENTIAL'), pair=pairs[0];
  const style=keyword(group,'POTENTIAL_TYPE','DISPERSION_FUNCTIONAL')[0]?.toUpperCase() || 'NONE';
  const model=keyword(pair,'TYPE')[0]?.toUpperCase() ?? 'INHERIT';
  const ref=keyword(pair,'REFERENCE_FUNCTIONAL')[0]?.toUpperCase();
  const supported=groups.length===1 && style==='PAIR_POTENTIAL' && pairs.length===1 &&
    ['DFTD3','DFTD3(BJ)','INHERIT'].includes(model) && ['PBE','BLYP'].includes(functional?.toUpperCase());
  const mismatch=!supported || ref!==functional?.toUpperCase() ||
    extraRows(group,['POTENTIAL_TYPE','DISPERSION_FUNCTIONAL']) ||
    extraRows(pair,['TYPE','REFERENCE_FUNCTIONAL','PARAMETER_FILE_NAME']) || group.sections.length!==1 ||
    pair?.sections.length;
  return {
    dispersion:supported,dispersionModel:supported ? model : undefined,
    dispersionFile:supported ? keyword(pair,'PARAMETER_FILE_NAME')[0] : undefined,
    omitDispersionFile:supported && !keyword(pair,'PARAMETER_FILE_NAME').length,
    omitDispersionRef:supported && !ref,
    dispersionRef:supported ? keyword(pair,'REFERENCE_FUNCTIONAL')[0] : undefined,
    // Preserve literal coefficients, never arbitrary directives from a template.
    dispersionScales:supported ? pair.rows.filter(([k,...a])=>/^(D3_SCALING|D3BJ_SCALING)$/i.test(k) &&
      a.length===(k.toUpperCase()==='D3_SCALING'?3:4) && a.every(v=>Number.isFinite(num(v)))) : [],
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

// Lift only one-shot presets with the same occupation, boundary and print
// semantics. Alternatives remain in the original project and get a warning.
function generatorElectronicOutputs(root,forces,subsys,global,dft,scf,runType,review) {
  const allDft=forces.flatMap(force=>sections(force,'DFT'));
  const collect=name=>allDft.flatMap(item=>sections(item,'PRINT').flatMap(node=>sections(node,name)));
  const moments=runType==='VIBRATIONAL_ANALYSIS' ? [] : collect('MOMENTS');
  const molden=collect('MO_MOLDEN');
  if (!moments.length && !molden.length) return {};
  const only=(node,key)=>repeated(node,key);
  const scalar=(node,key,fallback)=>{
    const list=only(node,key);
    return !list.length ? fallback : list.length===1 && list[0].length===1 ? list[0][0] : undefined;
  };
  const upper=(node,key,fallback)=>scalar(node,key,fallback)?.toUpperCase();
  const noFlag=(node,key)=>{
    const lines=only(node,key);
    return !lines.length || lines.length===1 && lines[0].length===1 && falseLogical.test(lines[0][0]);
  };
  const simple=(list,allowed)=>list.length===1 && list[0].args.length===1 &&
    list[0].args[0].toUpperCase()==='ON' && !list[0].sections.length && !extraRows(list[0],allowed) &&
    allowed.every(key=>only(list[0],key).length<=1);
  const off=list=>list.length===1 && /^OFF$/i.test(list[0].args[0] ?? '') &&
    list[0].args.length===1 && !list[0].rows.length && !list[0].sections.length;
  const method=upper(forces[0],'METHOD','QUICKSTEP'), qs=sections(dft,'QS'), cell=sections(subsys,'CELL');
  const poisson=sections(dft,'POISSON'), km=sections(dft,'KPOINTS'), kp=km[0];
  const plainGamma=!kp || km.length===1 && !kp.args.length && !kp.sections.length &&
    kp.rows.length===1 && upper(kp,'SCHEME')==='NONE';
  const supported=!review && forces.length===1 && allDft.length===1 && sections(dft,'PRINT').length===1 &&
    sections(root,'GLOBAL').length===1 && only(global,'RUN_TYPE').length===1 &&
    ['ENERGY','ENERGY_FORCE'].includes(runType) && ['QUICKSTEP','QS'].includes(method) &&
    qs.length<=1 && upper(qs[0],'METHOD','GPW')==='GPW' && sections(dft,'SCF').length<=1 && plainGamma &&
    cell.length===1 && upper(cell[0],'PERIODIC')==='NONE' &&
    poisson.length===1 && extraRows(poisson[0],['PERIODIC','PSOLVER'])===false && !poisson[0].sections.length &&
    upper(poisson[0],'PERIODIC')==='NONE' && upper(poisson[0],'PSOLVER')==='MT' &&
    num(scalar(dft,'CHARGE','0'))===0 && num(scalar(dft,'MULTIPLICITY','1'))===1 &&
    ['UKS','LSD','ROKS','RELAX_MULTIPLICITY'].every(key=>noFlag(dft,key)) &&
    !sections(scf,'SMEAR').some(enabledSection) && !sections(root,'EXT_RESTART').length &&
    sections(subsys,'KIND').every(node=>num(scalar(node,'MAGNETIZATION','0'))===0);
  const result={};
  if (moments.length && !off(moments)) {
    const [node]=moments, order=num(scalar(node,'MAX_MOMENT','1'));
    const reference=upper(node,'REFERENCE','ZERO');
    if (supported && simple(moments,['PERIODIC','MAX_MOMENT','REFERENCE','FILENAME']) &&
        falseLogical.test(scalar(node,'PERIODIC') ?? '') && [1,2].includes(order) &&
        ['ZERO','COM'].includes(reference) && scalar(node,'FILENAME','__STD_OUT__')==='__STD_OUT__')
      result.multipoles={order,reference};
    else result.reviewMultipoles=true;
  }
  if (molden.length && !off(molden)) {
    const [node]=molden, digits=num(scalar(node,'NDIGITS','3')), diag=sections(scf,'DIAGONALIZATION');
    if (supported && simple(molden,['GTO_KIND','NDIGITS','FILENAME']) &&
        upper(node,'GTO_KIND','SPHERICAL')==='SPHERICAL' && scalar(node,'FILENAME','MOS')==='MOS' &&
        Number.isInteger(digits) && digits>=3 && digits<=12 && num(scalar(scf,'ADDED_MOS','0'))===0 &&
        !sections(scf,'OT').some(enabledSection) && diag.length===1 && enabledSection(diag[0]))
      result.moMolden={digits};
    else result.reviewMolden=true;
  }
  return Object.keys(result).length ? {electronicOutputs:result} : {};
}

function generatorGapw(force,dft,scf,subsys,runType,functional,review) {
  if (!sections(dft,'QS').some(node=>keyword(node,'METHOD')[0]?.toUpperCase()==='GAPW')) return {};
  const cell=sections(subsys,'CELL'),poisson=sections(dft,'POISSON'),qs=sections(dft,'QS'),kinds=sections(subsys,'KIND');
  const exact=(node,name,value)=>{const rows=repeated(node,name);return rows.length===1 && rows[0].length===1 && rows[0][0].toUpperCase()===value;};
  const dftPrints=sections(dft,'PRINT');
  const supported=!review && exact(force,'METHOD','QUICKSTEP') && ['ENERGY','ENERGY_FORCE'].includes(runType) &&
    ['PADE','PBE'].includes(functional?.toUpperCase()) && exact(dft,'BASIS_SET_FILE_NAME','ALL_BASIS_SETS') &&
    exact(dft,'POTENTIAL_FILE_NAME','POTENTIAL') && exact(dft,'MULTIPLICITY','1') && exact(dft,'CHARGE','0') &&
    !repeated(dft,'UKS').length && !repeated(dft,'WFN_RESTART_FILE_NAME').length &&
    !dftPrints.some(node=>node.sections.length) && qs.length===1 && exact(qs[0],'METHOD','GAPW') &&
    !sections(dft,'KPOINTS').length && !sections(scf,'OT').some(enabledSection) && !sections(scf,'SMEAR').some(enabledSection) &&
    cell.length===1 && exact(cell[0],'PERIODIC','NONE') && poisson.length===1 &&
    exact(poisson[0],'PERIODIC','NONE') && exact(poisson[0],'PSOLVER','MT') && !poisson[0].sections.length &&
    !extraRows(poisson[0],['PERIODIC','PSOLVER']) && kinds.length>0 && kinds.every(node=>
      !extraRows(node,['ELEMENT','BASIS_SET','POTENTIAL']) && !node.sections.length &&
      /^(H|C|N|O)$/i.test(keyword(node,'ELEMENT')[0] ?? '') &&
      exact(node,'BASIS_SET','DZVP-ALL-PADE') && exact(node,'POTENTIAL','ALL'));
  return supported ? {gapw:true} : {reviewGapw:true};
}

function generatorSccs(dft,scf,subsys,runType,functional,review) {
  const blocks=sections(dft,'SCCS'),node=blocks[0];
  if (!node) return {};
  if (blocks.length===1 && !enabledSection(node) && !node.rows.length && !node.sections.length) return {};
  const standard={
    METHOD:'ANDREUSSI',DERIVATIVE_METHOD:'FFT',EPS_SCCS:.001,EPS_SCF:.3,MIXING:.6,MAX_ITER:100
  };
  const exact=(section,key,value)=>{
    const rows=repeated(section,key);
    return rows.length===1 && rows[0].length===1 &&
      (typeof value==='number' ? num(rows[0][0])===value : rows[0][0].toUpperCase()===value);
  };
  const epsilon=repeated(node,'RELATIVE_PERMITTIVITY'),val=epsilon.length===1 && epsilon[0].length===1 ? num(epsilon[0][0]) : NaN;
  const cavity=sections(node,'ANDREUSSI'),qs=section(dft,'QS'),poisson=section(dft,'POISSON');
  const supported=!review && blocks.length===1 && node.args.length===1 && trueLogical.test(node.args[0]) &&
    !extraRows(node,[...Object.keys(standard),'RELATIVE_PERMITTIVITY']) &&
    Object.entries(standard).every(([key,value])=>exact(node,key,value)) &&
    Number.isFinite(val) && val>=1 && val<=100 && cavity.length===1 && node.sections.length===1 &&
    !extraRows(cavity[0],['RHO_MIN','RHO_MAX']) && !cavity[0].sections.length &&
    exact(cavity[0],'RHO_MIN',.0001) && exact(cavity[0],'RHO_MAX',.001) &&
    runType==='ENERGY' && functional?.toUpperCase()==='PBE' && exact(qs,'METHOD','GPW') &&
    !sections(dft,'KPOINTS').length && !sections(scf,'OT').some(enabledSection) &&
    !sections(scf,'SMEAR').some(enabledSection) && !repeated(dft,'UKS').length &&
    exact(dft,'CHARGE',0) && exact(dft,'MULTIPLICITY',1) &&
    exact(section(subsys,'CELL'),'PERIODIC','XYZ') && exact(poisson,'PERIODIC','XYZ') &&
    exact(poisson,'PSOLVER','PERIODIC');
  return supported ? {sccs:{permittivity:val}} : {reviewSccs:true};
}

function generatorSlabDipole(dft,scf,subsys,runType,functional,review) {
  const rows=repeated(dft,'SURFACE_DIPOLE_CORRECTION'),dirs=repeated(dft,'SURF_DIP_DIR');
  const aliasUsed=['SURFACE_DIPOLE','SURF_DIP'].some(key=>repeated(dft,key).length);
  if (!rows.length && !aliasUsed) return {};
  if (!aliasUsed && rows.length===1 && rows[0].length===1 && falseLogical.test(rows[0][0])) return {};
  const axis=dirs.length===1 && dirs[0].length===1 ? dirs[0][0].toUpperCase() : undefined;
  const explicit=(node,key,val)=>{const hits=repeated(node,key);return hits.length===1 && hits[0].length===1 && hits[0][0].toUpperCase()===val;};
  const poisson=section(dft,'POISSON');
  const supported=!aliasUsed && !review && rows.length===1 &&
    (!rows[0].length || rows[0].length===1 && trueLogical.test(rows[0][0])) &&
    ['X','Y','Z'].includes(axis) && !['SURF_DIP_POS','SURF_DIP_SWITCH','CORE_CORR_DIP'].some(k=>repeated(dft,k).length) &&
    ['ENERGY','ENERGY_FORCE'].includes(runType) && functional?.toUpperCase()==='PBE' &&
    explicit(section(dft,'QS'),'METHOD','GPW') && explicit(section(subsys,'CELL'),'PERIODIC','XYZ') &&
    explicit(poisson,'PERIODIC','XYZ') && explicit(poisson,'PSOLVER','PERIODIC') &&
    explicit(dft,'CHARGE','0') && explicit(dft,'MULTIPLICITY','1') && !repeated(dft,'UKS').length &&
    !sections(dft,'KPOINTS').length && !sections(dft,'SCCS').some(enabledSection) &&
    !sections(scf,'SMEAR').some(enabledSection) && !sections(scf,'OT').some(enabledSection);
  return supported ? {slabDipole:{axis}} : {reviewSlabDipole:true};
}

// A short LIST stays on a single CP2K input record. Different projections may
// overlap, but counting an atom twice within one projection is ambiguous.
export function cp2kProjectionGroups(text,count) {
  if (typeof text!=='string' || !text.trim() || text.length>24000) return;
  const groups=text.trim().split(/;|\r?\n/);
  if (groups.length>32) return;
  const parsed=[];
  for (const group of groups) {
    const values=group.trim().split(/[ \t]+/);
    if (values.length>128 || group.trim().length>900 ||
        values.some(v=>!/^[1-9]\d*$/.test(v) || !Number.isSafeInteger(+v) || +v>count) ||
        new Set(values).size!==values.length) return;
    parsed.push(values.map(Number));
  }
  return parsed;
}

// Restore only settings the form can reproduce. A CELL boundary does not override
// POISSON/PERIODIC, whose CP2K default is XYZ even when CELL is non-periodic.
function generatorPoisson(dft,subsys,review) {
  if (!dft) return {};
  const blocks=sections(dft,'POISSON'),block=blocks[0],cells=sections(subsys,'CELL');
  const one=(node,name)=>keyword(node,name).join(' ').toUpperCase();
  const boundary=one(cells[0],'PERIODIC') || 'XYZ',electrostatic=one(block,'PERIODIC') || 'XYZ';
  if (!block && boundary==='XYZ') return {};
  const names=['PSOLVER','POISSON_SOLVER','POISSON'];
  const solvers=names.flatMap(name=>repeated(block,name));
  const check={reviewPoisson:true};
  if (review || !block || blocks.length!==1 || block.args.length || block.sections.length ||
      cells.length!==1 || repeated(cells[0],'PERIODIC').length>1 || boundary!==electrostatic ||
      extraRows(block,['PERIODIC',...names]) || solvers.length>1 ||
      block.rows.some(row=>row.length!==2)) return check;
  if (!solvers.length) return boundary==='XYZ' ? {} : check;
  return {electrostatic:{periodic:boundary,solver:solvers[0][0].toUpperCase()}};
}
function generatedBandPath(node,project) {
  const sets=sections(node,'KPOINT_SET');
  if (!node || node.args.length || !sets.length || sets.length>64 || node.sections.length!==sets.length ||
      node.rows.length!==2 || extraRows(node,['FILE_NAME','ADDED_MOS']) ||
      !project || keyword(node,'FILE_NAME').join(' ')!==project+'-bands.bs') return;
  const added=keyword(node,'ADDED_MOS').join(' ');
  if (!/^\d+$/.test(added) || Number(added)>10000) return;
  let count,previous;
  const path=[];
  for (const set of sets) {
    const n=keyword(set,'NPOINTS').join(' '),pair=repeated(set,'SPECIAL_POINT');
    if (set.args.length || set.sections.length || set.rows.length!==4 || pair.length!==2 ||
        pair.some(row=>row.length!==4 || row.some(token=>!token || /\s/.test(token))) ||
        keyword(set,'UNITS').join(' ').toUpperCase()!=='B_VECTOR' ||
        !/^\d+$/.test(n) || Number(n)<2 || Number(n)>1000 || count!=null && count!==Number(n)) return;
    count=Number(n);
    const [a,b]=pair.map(point=>point.join(' '));
    if (previous!==a) {
      if (previous!=null) path.push('');
      path.push(a);
    }
    path.push(b);previous=b;
  }
  // Labels, reciprocal axes, duplicated endpoints and path length are checked
  // against the actual opened frame by the same validator as manual entry.
  return {points:count,added:Number(added),path:path.join('\n')};
}
function generatorSampling(dft) {
  const grids=sections(dft,'KPOINTS');
  if (!grids.length) return {};
  const grid=grids[0],params=keyword(grid,'SCHEME');
  const simple=grids.length===1 && !grid.args.length && !grid.sections.length && grid.rows.length===1;
  if (simple && params.length===1 && /^GAMMA$/i.test(params[0])) return {};
  const mesh=params.length===4 && /^MONKHORST-PACK$/i.test(params[0]) &&
    params.slice(1).every(n=>/^\d+$/.test(n) && +n>=1 && +n<=64);
  if (simple && mesh) return {};
  return {reviewKpoints:true};
}
function generatorAnalysisPrint(dft,scf,project,review) {
  const groups=sections(dft,'PRINT'),out={};
  const uncertain=review || groups.length!==1 || groups[0]?.args.length;
  function active(name,flag) {
    const nodes=groups.flatMap(g=>sections(g,name));
    if (!nodes.length || nodes.length===1 && !enabledSection(nodes[0])) return;
    if (!uncertain && nodes.length===1) return nodes[0];
    out[flag]=true;
  }
  const legacy=active('PDOS','reviewPdos');
  const dos=groups.flatMap(g=>sections(g,'DOS')).filter(enabledSection);
  const unified=dos.some(node=>sections(node,'PDOS').length) ? active('DOS','reviewPdos') : undefined;
  const pdos=unified || legacy;
  if (legacy && dos.length) out.reviewPdos=true;
  if (pdos && sections(dft,'KPOINTS').length) out.reviewPdosMesh=true;
  if (pdos && !out.reviewPdos && !sections(pdos,'LDOS').length) {
    const empty=enabledSection(section(scf,'OT')) ? '0' : '-1';
    const projection=section(pdos,'PDOS');
    const children=unified ? pdos.sections.length===1 && projection && !projection.args.length &&
      !projection.rows.length && !projection.sections.length : !pdos.sections.length;
    if (pdos.args.join(' ').toUpperCase()==='ON' && children && !sections(dft,'KPOINTS').length &&
        pdos.rows.length===1 && keyword(pdos,'NLUMO').join(' ')===empty) {
      out.pdos=true;
      out.pdosSyntax=unified ? '2026.2' : '9.1';
    } else out.reviewPdos=true;
  }
  const cubes={};
  for (const [name,field] of [['E_DENSITY_CUBE','cube'],['V_HARTREE_CUBE','espCube']]) {
    const node=active(name,'reviewDensityCubes');
    if (!node) continue;
    const stride=keyword(node,'STRIDE');
    if (node.args.join(' ').toUpperCase()!=='ON' || node.rows.length!==1 || node.sections.length ||
        stride.length!==3 || !stride.every(n=>/^\d+$/.test(n) && +n===+stride[0]) ||
        +stride[0]<1 || +stride[0]>64 || cubes.cubeStride!=null && cubes.cubeStride!==+stride[0]) {
      out.reviewDensityCubes=true;
    } else {cubes[field]=true;cubes.cubeStride=+stride[0];}
  }
  if (!out.reviewDensityCubes && cubes.cubeStride) out.densityCubes=cubes;
  const band=active('BAND_STRUCTURE','reviewBand');
  if (band) {
    const value=generatedBandPath(band,project);
    if (value) out.bandOutput=value;
    else out.reviewBand=true;
  }
  return out;
}

function generatorLdos(dft,scf,runType,functional,count,review) {
  const print=sections(dft,'PRINT'),pdos=print.flatMap(p=>[...sections(p,'PDOS'),...sections(p,'DOS')]);
  const blocks=pdos.flatMap(p=>sections(p,'LDOS'));
  if (!blocks.length) return {};
  const manual={reviewLdos:true},node=pdos[0],unified=node.name==='DOS',kinds=sections(node,'PDOS');
  if (unified && (kinds.length!==1 || kinds[0].args.length || kinds[0].rows.length || kinds[0].sections.length)) return manual;
  if (review || !['ENERGY','ENERGY_FORCE'].includes(runType) || functional?.toUpperCase()!=='PBE' ||
      print.length!==1 || print[0].args.length || pdos.length!==1 || node.args.join(' ').toUpperCase()!=='ON' ||
      node.rows.length!==1 || keyword(node,'NLUMO').join(' ')!=='-1' || node.sections.length!==blocks.length+Number(unified) ||
      keyword(section(dft,'QS'),'METHOD').join(' ').toUpperCase()!=='GPW' ||
      keyword(dft,'CHARGE').join(' ')!=='0' || keyword(dft,'MULTIPLICITY').join(' ')!=='1' ||
      repeated(dft,'UKS').length || sections(dft,'KPOINTS').length || sections(dft,'SCCS').some(enabledSection) ||
      sections(scf,'SMEAR').some(enabledSection) || sections(scf,'OT').some(enabledSection)) return manual;
  const components=repeated(blocks[0],'COMPONENTS').length>0;
  for (const b of blocks) {
    if (b.args.length || b.sections.length || b.rows.length!==(components ? 2 : 1) ||
        repeated(b,'LIST').length!==1 || (components && keyword(b,'COMPONENTS').join(' ').toUpperCase()!=='TRUE')) return manual;
  }
  if (blocks.some(b=>!keyword(b,'LIST').length)) return manual;
  const groups=cp2kProjectionGroups(blocks.map(b=>keyword(b,'LIST').join(' ')).join('\n'),count);
  return groups ? {ldos:{syntax:unified ? '2026.2' : '9.1',groups,components}} : manual;
}

function generatorTotalDos(dft,scf,subsys,runType,functional,review) {
  const groups=sections(dft,'PRINT'),blocks=groups.flatMap(node=>sections(node,'DOS'))
    .filter(node=>!sections(node,'LDOS').length && !sections(node,'PDOS').length);
  if (!blocks.length) return {};
  const node=blocks[0];
  if (blocks.length===1 && !enabledSection(node) && !node.rows.length && !node.sections.length) return {};
  const kp=sections(dft,'KPOINTS'),mesh=repeated(kp[0],'SCHEME'),params=mesh[0] ?? [];
  const delta=repeated(node,'DELTA_E'),deltaHa=delta.length===1 && delta[0].length===1 ? num(delta[0][0]) : NaN;
  const valid=!review && functional?.toUpperCase()==='PBE' && ['ENERGY','ENERGY_FORCE'].includes(runType) &&
    blocks.length===1 && groups.length===1 && node.args.length===1 && /^ON$/i.test(node.args[0]) &&
    deltaHa>=.0001 && deltaHa<=.1 && !extraRows(node,['DELTA_E','FILENAME']) && !node.sections.length &&
    repeated(node,'FILENAME').length===1 && keyword(node,'FILENAME').join(' ')==='DOS' &&
    kp.length===1 && kp[0].rows.length===1 && !kp[0].sections.length && !kp[0].args.length &&
    params.length===4 && params[0].toUpperCase()==='MONKHORST-PACK' &&
    params.slice(1).every(n=>/^\d+$/.test(n) && +n>=1 && +n<=64) && params.slice(1).some(n=>+n>1) &&
    keyword(section(dft,'QS'),'METHOD').join(' ').toUpperCase()==='GPW' &&
    keyword(section(subsys,'CELL'),'PERIODIC').join(' ').toUpperCase()==='XYZ' &&
    !sections(scf,'OT').some(enabledSection) && !repeated(dft,'UKS').length &&
    keyword(dft,'CHARGE').join(' ')==='0' && keyword(dft,'MULTIPLICITY').join(' ')==='1';
  return valid ? {totalDos:{delta:deltaHa}} : {reviewTotalDos:true};
}

function generatorTddfpt(force,dft,scf,subsys,runType,functional,review) {
  const properties=sections(force,'PROPERTIES'),blocks=properties.flatMap(node=>sections(node,'TDDFPT'));
  if (!blocks.length) return {};
  const [node]=blocks,xc=section(node,'XC'),fun=section(xc,'XC_FUNCTIONAL');
  const states=keyword(node,'NSTATES'),tol=keyword(node,'CONVERGENCE');
  const enabled=keyword(xc,'2ND_DERIV_ANALYTICAL').join(' ');
  const k=section(dft,'KPOINTS'),poisson=section(dft,'POISSON');
  const yes=!review && blocks.length===1 && properties.length===1 && node.args.length===0 &&
    properties[0].sections.length===1 && node.sections.length===1 && xc?.sections.length===1 &&
    fun?.args.length===1 && fun.args[0].toUpperCase()==='PBE' && !fun.rows.length && !fun.sections.length &&
    !extraRows(node,['NSTATES','MAX_ITER','CONVERGENCE','RKS_TRIPLETS']) &&
    !extraRows(xc,['2ND_DERIV_ANALYTICAL']) && trueLogical.test(enabled) &&
    falseLogical.test(keyword(node,'RKS_TRIPLETS').join(' ')) &&
    states.length===1 && /^\d+$/.test(states[0]) && +states[0]>=1 && +states[0]<=6 &&
    num(keyword(node,'MAX_ITER').join(' '))===100 && tol.length===2 && /^\[ev\]$/i.test(tol[0]) && num(tol[1])===.00001 &&
    runType==='ENERGY' && functional?.toUpperCase()==='PBE' && !k &&
    keyword(section(dft,'QS'),'METHOD').join(' ').toUpperCase()==='GPW' &&
    keyword(section(subsys,'CELL'),'PERIODIC').join(' ').toUpperCase()==='NONE' &&
    keyword(poisson,'PERIODIC').join(' ').toUpperCase()==='NONE' && keyword(poisson,'PSOLVER').join(' ').toUpperCase()==='MT' &&
    keyword(dft,'CHARGE').join(' ')==='0' && keyword(dft,'MULTIPLICITY').join(' ')==='1' &&
    !repeated(dft,'UKS').length && !sections(scf,'SMEAR').some(enabledSection) && !sections(scf,'OT').some(enabledSection);
  return yes ? {tddfpt:{states:+states[0]}} : {reviewTddfpt:true};
}

function generatorBsse(force,subsys,runType,n,review) {
  if (runType!=='BSSE') return {};
  const cards=sections(force,'BSSE'),groups=sections(cards[0],'FRAGMENT'),configs=sections(cards[0],'CONFIGURATION');
  const expected=['1 0|1 0','0 1|0 1','1 1|1 0','1 1|0 1','1 1|1 1'];
  const lists=groups.map(group=>keyword(group,'LIST')), all=lists.flat(), kinds=sections(subsys,'KIND');
  const real=kinds.filter(node=>!/_ghost$/i.test(node.args[0] ?? ''));
  const okay=!review && cards.length===1 && !cards[0].args.length && !cards[0].rows.length &&
    cards[0].sections.length===7 && groups.length===2 && all.length===n && new Set(all.map(Number)).size===n &&
    groups.every((group,i)=>!group.args.length && !group.sections.length && group.rows.length===1 && lists[i].length &&
      lists[i].every(x=>/^\d+$/.test(x) && +x>=1 && +x<=n)) &&
    configs.length===5 && configs.every((entry,i)=>!entry.args.length && !entry.sections.length &&
      !extraRows(entry,['GLB_CONF','SUB_CONF','CHARGE','MULTIPLICITY']) &&
      keyword(entry,'GLB_CONF').join(' ')+'|'+keyword(entry,'SUB_CONF').join(' ')===expected[i] &&
      keyword(entry,'CHARGE').join(' ')==='0' && keyword(entry,'MULTIPLICITY').join(' ')==='1') &&
    real.length>0 && kinds.length===2*real.length && real.every(node=>{
      const ghost=kinds.find(other=>other.args[0]?.toUpperCase()===node.args[0]?.toUpperCase()+'_GHOST');
      return ghost && !ghost.sections.length && !extraRows(ghost,['ELEMENT','BASIS_SET','GHOST']) &&
        keyword(ghost,'ELEMENT').join(' ')===keyword(node,'ELEMENT').join(' ') &&
        keyword(ghost,'BASIS_SET').join(' ')===keyword(node,'BASIS_SET').join(' ') && trueLogical.test(keyword(ghost,'GHOST')[0] ?? '');
    });
  return okay ? {bsse:{a:lists[0].join(' '),b:lists[1].join(' ')}} : {reviewBsse:true};
}
function generatorOptimization(node,runType) {
  if (!node) return {};
  const type=keyword(node,'TYPE')[0]?.toUpperCase();
  const supported=runType==='CELL_OPT' ? !type || type==='DIRECT_CELL_OPT' :
    !type || type==='MINIMIZATION' || type==='TRANSITION_STATE';
  const ts=sections(node,'TRANSITION_STATE'),dimerBlock=sections(ts[0],'DIMER');
  const motion=sections(dimerBlock[0],'DIMER_VECTOR'),v=motion[0];
  const rawVector=v?.rows.map(row=>row.map(num));
  const rotations=sections(dimerBlock[0],'ROT_OPT'),rot=rotations[0];
  const twoPointCG=block=>{
    const cg=section(block,'CG'),line=section(cg,'LINE_SEARCH');
    return keyword(block,'OPTIMIZER').join(' ').toUpperCase()==='CG' && sections(block,'CG').length===1 &&
      !cg.args.length && !cg.rows.length && cg.sections.length===1 && line && !line.args.length &&
      line.rows.length===1 && !line.sections.length && keyword(line,'TYPE').join(' ').toUpperCase()==='2PNT';
  };
  const explicitCG=rotations.length===1 && !rot.args.length && rot.sections.length===1 && rot.rows.length===1 &&
    twoPointCG(rot) && twoPointCG(node);
  const drArgs=keyword(dimerBlock[0],'DR');
  const dr=drArgs.length===1 ? num(drArgs[0]) : drArgs.length===2 &&
    /^\[(?:bohr|angstrom)\]$/i.test(drArgs[0]) ? num(drArgs[1]) * (/bohr/i.test(drArgs[0]) ? bohr : 1) : NaN;
  const dimer=type==='TRANSITION_STATE' && runType==='GEO_OPT' && supported && ts.length===1 &&
    !extraRows(ts[0],['METHOD']) && keyword(ts[0],'METHOD').join(' ').toUpperCase()==='DIMER' &&
    ts[0].sections.length===1 && dimerBlock.length===1 && !extraRows(dimerBlock[0],['DR']) &&
    dimerBlock[0].sections.length===2 && explicitCG && motion.length===1 && !v.args.length && !v.sections.length &&
    rawVector.length>=2 && rawVector.length<=256 && rawVector.every(row=>row.length===3 && row.every(Number.isFinite)) &&
    dr>=1e-5 && dr<=.2 ? {dr,vector:rawVector.map(row=>row.join(' ')).join('; ')} : undefined;
  const optimizer=keyword(node,'OPTIMIZER','MINIMIZER')[0]?.toUpperCase() || 'BFGS';
  const bfgs=sections(node,'BFGS'), lbfgs=sections(node,'LBFGS');
  return {
    ...(dimer ? {dimer} : type==='TRANSITION_STATE' || ts.length ? {reviewDimer:true} : {}),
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
    tuning.mixingMethod=method;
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
    (scalar(qs,'METHOD') && !['GPW','GAPW'].includes(scalar(qs,'METHOD').toUpperCase())) ||
    extra(outer,['EPS_SCF','MAX_SCF']) || extra(ot,['MINIMIZER','LINESEARCH','LINE_SEARCH','PRECONDITIONER','ENERGY_GAP']) ||
    extra(mixing,['METHOD','ALPHA','NBROYDEN','NBUFFER','NPULAY','NMULTISECANT',...(method==='PULAY_MIXING' ? ['PULAY_ALPHA','PULAY_BETA'] : [])]) ||
    (mixing && (!enabledSection(mixing) || enabledSection(ot) || !method ||
      method==='DIRECT_P_MIXING' && extraRows(mixing,['METHOD','ALPHA']))) ||
    extra(nose,['LENGTH','MTS','MULTIPLE_TIME_STEPS','MULT_T_STEPS','TIMECON']) || (nose && type!=='NOSE') ||
    thermostat?.rows.some(([key])=>key.toUpperCase()!=='TYPE') ||
    thermostat?.sections.some(node=>node.name!==type));
  return tuning;
}

// Only normalize RUN_TYPE synonyms for tasks the generator already supports.
// Keep the parsed tree intact for callers that need the original spelling.
const runAliases=new Map([
  ['MOLECULAR_DYNAMICS','MD'],['GEOMETRY_OPTIMIZATION','GEO_OPT'],['NORMAL_MODES','VIBRATIONAL_ANALYSIS']
]);
function uniqueScalar(node,...names) {
  const rows=node?.rows.filter(row=>names.includes(row[0].toUpperCase())) ?? [];
  if (!rows.length) return;
  if (rows.length!==1 || rows[0].length!==2 || !rows[0][1].trim()) {
    const key=names.join(' / ');
    throw Object.assign(Error('CP2K &'+node.name+' 中的 '+key+' 只能指定一次，且需要一个值。'),
      {english:'Specify '+key+' only once in CP2K &'+node.name+', with a single value.'});
  }
  return rows[0][1];
}

export function readCp2kInput(text,{allowBare=false}={}) {
  const {root,warnings}=parseCp2kInputTree(text);
  const force=sections(root,'FORCE_EVAL');
  const systems=[...force.flatMap(node=>sections(node,'SUBSYS')),...sections(root,'SUBSYS')];
  if (systems.length>1) throw Error('输入含多个 SUBSYS，请打开其中明确的坐标文件或单独的 SUBSYS 片段。');
  const subsys=systems[0] || root;
  const cell=cellGeometry(section(subsys,'CELL'));
  const topologies=sections(subsys,'TOPOLOGY');
  if (topologies.length>1) throw Object.assign(Error('同一个 SUBSYS 中只能指定一个 &TOPOLOGY。'),
    {english:'Specify only one &TOPOLOGY per SUBSYS.'});
  const topology=topologies[0];
  const mol=keyword(topology,'MULTIPLE_UNIT_CELL');
  const copies=mol.length ? mol : keyword(section(subsys,'CELL'),'MULTIPLE_UNIT_CELL');
  const replicated=copies.some(n=>num(n)!==1);
  if (replicated) warnings.push('输入设置了 MULTIPLE_UNIT_CELL，需选择 CP2K 已展开的实际坐标才能映射固定编号。');
  const kindSettings=sections(subsys,'KIND').map(node=>({node,...cp2kKindLibraries(node)}));
  const kinds=new Map(kindSettings.map(kind=>[kind.node.args[0]?.toUpperCase(),kind.element]));
  const coord=section(subsys,'COORD');
  const atoms=coord ? atomRows(coord,kinds,cell) :
    allowBare && root.sections.length===0 && !warnings.length ? atomRows(root,kinds,cell,true) : [];
  const coordinate=uniqueScalar(topology,'COORD_FILE_NAME','COORD_FILE');
  const format=(uniqueScalar(topology,'COORD_FILE_FORMAT','COORDINATE') || '').toUpperCase();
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
  const admm=Boolean(section(dft,'AUXILIARY_DENSITY_MATRIX_METHOD'));
  // The builder writes the auxiliary file last. CP2K searches the same list for all KINDs.
  const hasAuxiliaryFile=admm && basisFiles.length>1;
  const on=value=>/^(?:T|TRUE|YES|ON|1|\.TRUE\.)$/i.test(value ?? '');
  const declaredRun=uniqueScalar(global,'RUN_TYPE');
  const task=runAliases.get(declaredRun?.toUpperCase()) ?? declaredRun;
  const runType=task?.toUpperCase();
  const optimization=['CELL_OPT','GEO_OPT'].includes(runType) ? section(motion,runType) : undefined;
  const cellOpt=runType==='CELL_OPT' ? optimization : undefined;
  const keepAngles=cellOpt?.rows.findLast(row=>row[0].toUpperCase()==='KEEP_ANGLES');
  const stepStart=num(keyword(md,'STEP_START_VAL')[0]), startTime=keyword(md,'TIME_START_VAL');
  const scale={'[fs]':1,'[ps]':1000,'[as]':.001};
  const timeStart=startTime[0]?.startsWith('[') ? num(startTime[1])*scale[startTime[0].toLowerCase()] : num(startTime[0]);
  const project=keyword(global,'PROJECT_NAME')[0] ?? keyword(global,'PROJECT')[0];
  const reviewDft=force.length!==1 || sections(force[0],'DFT').length!==1 || warnings.length>0;
  const settings={runType:task,ensemble:keyword(md,'ENSEMBLE')[0],
    stepStart:Number.isSafeInteger(stepStart) ? stepStart : undefined,timeStart:Number.isFinite(timeStart) ? timeStart : undefined,
    project,
    ...generatorPoisson(dft,subsys,reviewDft),
    ...generatorSampling(dft),
    ...generatorAnalysisPrint(dft,scf,project,reviewDft),
    cutoff:keyword(grid,'CUTOFF').join(' '),relativeCutoff:keyword(grid,'REL_CUTOFF','RELATIVE_CUTOFF').join(' '),
    epsScf:keyword(scf,'EPS_SCF').join(' '),kpoints:keyword(section(dft,'KPOINTS'),'SCHEME').join(' '),
    functional:hybrid || xcFunctional?.args.join(' '),customHybrid:Boolean(hf && !hybrid),print:uniqueScalar(global,'PRINT_LEVEL','IOLEVEL'),
    charge:keyword(dft,'CHARGE')[0],multiplicity:keyword(dft,'MULTIPLICITY')[0],
    basisFile:basisFiles[0]?.[0],auxBasisFile:hasAuxiliaryFile ? basisFiles.at(-1)[0] : admm ? basisFiles[0]?.[0] : undefined,
    extraBasisFiles:basisFiles.slice(1,hasAuxiliaryFile ? -1 : undefined).map(row=>row[0]).join('\n'),
    potentialFile:keyword(dft,'POTENTIAL_FILE_NAME')[0],
    admm,hfxTable:keyword(interaction,'T_C_G_DATA')[0],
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
    ...generatorBsse(force[0],subsys,runType,atoms.length,force.length!==1 || warnings.length>0 || Boolean(coordinate || cell?.file) || replicated),
    ...generatorTddfpt(force[0],dft,scf,subsys,runType,xcFunctional?.args[0],
      force.length!==1 || warnings.length>0 || Boolean(coordinate || cell?.file) || replicated || Boolean(hf)),
    ...generatorLdos(dft,scf,runType,xcFunctional?.args[0],atoms.length,
      force.length!==1 || warnings.length>0 || Boolean(coordinate || cell?.file || hf) || replicated),
    ...generatorTotalDos(dft,scf,subsys,runType,xcFunctional?.args[0],force.length!==1 || warnings.length>0 || replicated),
    ...generatorSlabDipole(dft,scf,subsys,runType,xcFunctional?.args[0],
      force.length!==1 || warnings.length>0 || Boolean(coordinate || cell?.file) || replicated ||
      Boolean(section(root,'EXT_RESTART')) || Boolean(hf)),
    ...generatorSccs(dft,scf,subsys,runType,xcFunctional?.args[0],
      force.length!==1 || warnings.length>0 || Boolean(coordinate || cell?.file) || replicated ||
      Boolean(section(root,'EXT_RESTART')) || Boolean(hf)),
    ...generatorVibration(root,dft,runType,cell),
    ...generatorGapw(force[0],dft,scf,subsys,runType,xcFunctional?.args[0],
      force.length!==1 || sections(force[0],'DFT').length!==1 || warnings.length>0 || Boolean(coordinate || cell?.file) ||
      replicated || Boolean(section(root,'EXT_RESTART')) || Boolean(hf) || Boolean(section(xc,'VDW_POTENTIAL'))),
    ...generatorRealSpaceCubes(force[0],dft,scf,runType,warnings.length>0),
    ...generatorElectronicOutputs(root,force,subsys,global,dft,scf,runType,warnings.length>0 || replicated || Boolean(coordinate || cell?.file)),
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
  // Current CP2K accepts PINT_UNIT as an alias for UNIT. PINT paths
  // themselves do not describe a single conventional set of velocities.
  const isUnit=row=>/^(?:PINT_)?UNIT$/i.test(row[0]);
  const declarations=velocities?.rows.filter(isUnit) ?? [];
  const declaredUnit=declarations[0]?.slice(1).join('').toLowerCase();
  const invalidUnit=declarations.length>1||declarations.length===1&&normalizeVelocityUnit(declaredUnit)==='unknown';
  const velocityRows=velocities?.rows.filter(row=>!isUnit(row)) ?? [];
  const hasVelocities=Boolean(atoms.length && velocityRows.length===atoms.length &&
    velocityRows.every(row=>row.length===3 && row.every(value=>Number.isFinite(num(value)))));
  const beforeFixed=warnings.length;
  const fixed=fixedRules(root,warnings);
  const inRange=fixed.every(rule=>rule.ranges.every(([,last])=>last<=atoms.length));
  // decorateCp2kFrame needs both a lattice and valid indices to apply fixed
  // masks. For external coordinates or cells, defer to the linked frame.
  const unmapped=atoms.length && !coordinate && (!inRange || !cell?.cell && !cell?.file);
  if (warnings.length>beforeFixed || fixed.length && (replicated || unmapped)) settings.reviewFixed=true;
  Object.assign(settings,generatorCollective(root,subsys,atoms,cell,runType,
    force.length!==1 || systems.length!==1 || warnings.length>0 || replicated || !inRange || Boolean(coordinate || cell?.file)));
  // Only a literal, unambiguous COORD / VELOCITY pair is evidence for a
  // fresh MD start. Do not attach these rows to later trajectory frames
  // or reinterpret external restarts or replicated structures.
  const inline=hasVelocities && !invalidUnit && !warnings.length && !replicated && !coordinate && !cell?.file &&
    (!fixed.length || cell?.cell && inRange) &&
    sections(subsys,'COORD').length===1 && sections(subsys,'VELOCITY').length===1 &&
    !velocities.args.length && !velocities.sections.length && sections(subsys,'CELL').length<=1 &&
    !section(root,'EXT_RESTART') && !sections(root,'MOTION').some(m=>section(m,'PINT')) && force.length<=1;
  // The legacy inlineVelocities field always means atomic units.
  const vectors=inline ? velocityRows.map(row=>row.map(num)) : undefined;
  const kindFlag=section(section(motion,'PRINT'),'TRAJECTORY')?.rows.findLast(row=>row[0].toUpperCase()==='PRINT_ATOM_KIND');
  return {atoms,cell,coordinate,format,fixed,settings,warnings,replicated,dynamicCell,hasVelocities,
    ...(kindFlag&&on(kindFlag[1]??'T')&&{trajectoryKindNames:true}),
    ...(inline && !declaredUnit && {inlineVelocities:vectors}),
    ...(inline && declaredUnit && {declaredVelocities:{unit:declaredUnit,rows:vectors}}),
    ...(velocities && !inline && {velocityIssue:invalidUnit?'unit':hasVelocities?'ambiguous':'rows'})};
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

// CP2K's simple preprocessor compares strings (including case), not JS
// booleans. Refuse richer syntax instead of silently choosing a branch.
function cp2kCondition(expression) {
  const items=expression.trim().split(/(==|\/=)/).map(s=>s.trim());
  const operand=s=>/^(?:[a-zA-Z0-9_.+:/-]*|"[^"]*"|'[^']*')$/.test(s);
  if (items.length===1 && operand(items[0])) return !['','0'].includes(items[0]);
  if (items.length===3 && operand(items[0]) && operand(items[2])) return (items[0]===items[2])===(items[1]==='==');
  throw Error('无法确定 @IF 条件，请用目标 CP2K --echo 核对。');
}

export async function expandCp2kInput(path,read,{maxDepth=12,maxChars=8_000_000,onFile,onLine,onDirective}={}) {
  const variables=new Map(), active=new Set(), parts=[], base=path.slice(0,path.lastIndexOf('/')+1);
  let length=0,generated=0,visits=0;
  function replace(text,row) {
    const result=text.replace(/\$\{(\w+)\}|\$(\w+)/g,(all,one,two)=>{
      const name=one ?? two,definition=variables.get(name);
      if (!definition) throw Error('CP2K 输入存在未定义变量 $'+name+'。');
      generated+=definition.value.length;
      if (generated>maxChars) throw Error('CP2K 变量展开超过读取上限。');
      onDirective?.({...row,kind:'use',name,source:definition.row,value:definition.value});
      return definition.value;
    });
    if (/\$\{|\$\w/.test(result)) throw Error('CP2K 输入存在未定义变量或未支持的变量语法。');
    return result;
  }
  async function expand(file,depth) {
    if (active.has(file) || depth>maxDepth) throw Error('CP2K 输入的 @INCLUDE 循环或层级过深。');
    if (++visits>4096) throw Error('@INCLUDE 引用数量超限。');
    const content=await read(file);
    if (typeof content!=='string') throw Error('无法读取 @INCLUDE '+file);
    length+=content.length;if (length>maxChars) throw Error('CP2K 输入和包含文件超过读取上限。');
    onFile?.(file,content);
    active.add(file);
    let condition;
    for (const {index,raw,value:line} of logicalLines(content)) {
      const row={file,index,raw,depth};
      try {
        if (/^@IF(?:\s|$)/i.test(line)) {
          if (condition) throw Error('暂不展开嵌套 @IF。');
          const expression=replace(line.slice(3).trim(),row);
          condition={...row,kind:'if',expression,enabled:cp2kCondition(expression)};
          onDirective?.(condition);
          continue;
        }
        if (/^@ENDIF$/i.test(line)) {
          if (!condition) throw Error('@ENDIF 没有同文件的 @IF。');
          onDirective?.({...row,kind:'endif',source:condition});
          condition=null;
          continue;
        }
        if (/^@(?:ELSE|ELIF|ENDIF)\b/i.test(line)) throw Error('无法展开 '+words(line)[0]+'。');
        if (condition && !condition.enabled) {
          onDirective?.({...row,kind:'inactive',source:condition});
          continue;
        }
        const directive=/^@(SET|INCLUDE)\s+(.+)$/i.exec(line);
        if (directive?.[1].toUpperCase()==='SET') {
          const [name,...fields]=words(directive[2]);
          if (!/^\w+$/.test(name ?? '')) throw Error('@SET 变量名无法识别。');
          const value=replace(fields.join(' '),row);
          variables.set(name,{row,value});
          onDirective?.({...row,kind:'set',name,value});
        } else if (directive?.[1].toUpperCase()==='INCLUDE') {
          const [child,...extra]=words(replace(directive[2],row));
          if (!child || extra.length || child.startsWith('/') || child.includes('\\') ||
              child.split('/').some(part=>part==='..' || !part) || /[$:\x00-\x1f]/.test(child))
            throw Error('无法从当前目录读取 @INCLUDE '+(child ?? '')+'。请打开包含完整坐标的输入或重启文件。');
          const target=base+child.split('/').filter(part=>part!=='.').join('/');
          onDirective?.({...row,kind:'include',target});
          await expand(target,depth+1);
        } else if (line.startsWith('@')) {
          throw Error('该输入含 '+words(line)[0]+'。请打开已展开的输入或重启文件。');
        } else {
          const expanded=replace(line,row);
          if (expanded.startsWith('@')) throw Error('暂不展开由变量创建的预处理指令。');
          parts.push(expanded);
          onLine?.({file,index,raw,expanded});
        }
      } catch (e) {
        if (e.cp2kSource) throw e;
        throw Object.assign(Error(file.slice(base.length)+':'+(index+1)+' '+e.message),{cp2kSource:row});
      }
    }
    if (condition) throw Object.assign(Error(file.slice(base.length)+':'+(condition.index+1)+' @IF 缺少同文件的 @ENDIF。'),{cp2kSource:condition});
    active.delete(file);
  }
  await expand(path,0);
  return parts.join('\n');
}

export function cp2kInitialSource(model,{readVelocities=false}={}) {
  if (!model.atoms?.length) throw Error('该 CP2K 输入没有内嵌坐标。');
  const raw={atoms:model.atoms,units:'angstrom',origin:[0,0,0],pbc:[false,false,false]};
  const rows=model.inlineVelocities??(readVelocities ? model.declaredVelocities?.rows : undefined);
  if (rows) {
    // Keep the native values separate. Other writers must not interpret
    // them as automatic Å/fs velocities or copy them into a new engine.
    raw.cp2kVelocityUnit=model.declaredVelocities?.unit??'bohr/au_t';
    raw.atoms=raw.atoms.map((atom,i)=>({...atom,cp2kVelocity:rows[i].slice()}));
  } else if (readVelocities && model.velocityIssue) raw.unreadVelocity=true;
  const reference={model,expected:model.atoms.map(atom=>atom.element),initial:true};
  return {count:1,format:'cp2k-input',units:'angstrom',warnings:[],explicitIds:true,constraintBasis:'lattice',cp2kSettings:model.settings,getFrame:index=>{
    if (index!==0) throw RangeError('该输入只包含一帧结构。');
    return decorateCp2kFrame(raw,reference);
  }};
}
function cp2kTime(frame) {
  // A preserved title can refer to an earlier calculation. Use the same
  // explicit frame clock as trajectoryClock before consulting CP2K metadata.
  if (Number.isFinite(frame.timeFs)) return frame.timeFs;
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
