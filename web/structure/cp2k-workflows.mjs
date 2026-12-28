import {expandCp2kInput,cp2kFileMode,cp2kFileArgument} from './cp2k-input.mjs';
import {cp2kBasisName} from './cp2k-basis-index.mjs';
import {cross,dot,measurementPoints,norm,sub} from './visual/bonds.mjs';

const pathValue=/^[^"'!#\x00-\x1f]+$/;
const decimal=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[ed][+-]?\d+)?$/i;
const real=value=>decimal.test(value) ? Number(value.replace(/d/i,'e')) : NaN;
const finite=value=>Number.isFinite(real(value));
const positive=value=>finite(value) && real(value)>0;
const positiveInt=value=>/^\d+$/.test(value) && positive(value);
const token=value=>/^[\w.+-]+$/.test(value);
const quantity=(units,check=positive)=>value=>{
  const match=/^(?:\[([^\]]+)\]\s*)?(\S+)$/.exec(value);
  return match && (!match[1] || units.includes(match[1].toLowerCase())) && check(match[2]);
};
const file=value=>pathValue.test(value);
const choice=(...values)=>value=>values.includes(value.toUpperCase());
const logical=choice('T','F','TRUE','FALSE','ON','OFF','YES','NO','.TRUE.','.FALSE.');
const scfFields={EPS_SCF:positive,MAX_SCF:positiveInt,ADDED_MOS:value=>/^-?\d+$/.test(value),SCF_GUESS:token};
const forms=new Map([
  ['GLOBAL',{PROJECT:token,PROJECT_NAME:token,RUN_TYPE:choice('ENERGY','ENERGY_FORCE','GEO_OPT','CELL_OPT','MD'),PRINT_LEVEL:choice('SILENT','LOW','MEDIUM','HIGH','DEBUG')}],
  ['FORCE_EVAL/DFT',{CHARGE:value=>/^[+-]?\d+$/.test(value),MULTIPLICITY:positiveInt,UKS:logical}],
  ['FORCE_EVAL/DFT/MGRID',{CUTOFF:quantity(['ry','hartree','ha','ev']),REL_CUTOFF:quantity(['ry','hartree','ha','ev'])}],
  ['FORCE_EVAL/DFT/SCF',scfFields],
  ['FORCE_EVAL/DFT/SCF/MIXING',{ALPHA:positive,NBROYDEN:positiveInt}],
  ['FORCE_EVAL/DFT/SCF/SMEAR',{ELECTRONIC_TEMPERATURE:quantity(['k'])}],
  ['FORCE_EVAL/DFT/KPOINTS',{SCHEME:value=>/^(?:GAMMA|MONKHORST-PACK +[1-9]\d* +[1-9]\d* +[1-9]\d*)$/i.test(value)}],
  ['FORCE_EVAL/SUBSYS/KIND',{BASIS_SET:value=>cp2kBasisName.test(value),POTENTIAL:token,MAGNETIZATION:finite}],
  ['FORCE_EVAL/SUBSYS/KIND/DFT_PLUS_U',{L:choice('0','1','2','3'),U_MINUS_J:quantity(['ev','hartree','ha'],finite)}],
  ['MOTION/MD',{ENSEMBLE:choice('NVE','NVT','NPT_I','NPT_F'),STEPS:positiveInt,TIMESTEP:quantity(['fs','ps']),TEMPERATURE:quantity(['k'])}],
  ['MOTION/GEO_OPT',{OPTIMIZER:choice('BFGS','LBFGS','CG'),MAX_ITER:positiveInt}],
  ['MOTION/CELL_OPT',{OPTIMIZER:choice('BFGS','LBFGS','CG'),MAX_ITER:positiveInt}]
]);
export const cp2kArchivePath=name=>name.length<=220 && name.split('/').every(part=>part && !/^[. ]|[. ]$|[\\:*?"<>|\x00-\x1f]/.test(part) &&
  !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(part));

function editableLine(raw) {
  const match=/^(\uFEFF?[ \t]*[A-Za-z_][\w-]*[ \t]+)(.*)$/.exec(raw);
  if (!match) return null;
  const [,prefix,tail]=match;
  const comment=tail.match(/"(?:\\.|[^"])*"|'(?:\\.|[^'])*'|[!#].*$/g)?.find(word=>/^[!#]/.test(word));
  const value=(comment ? tail.slice(0,tail.lastIndexOf(comment)) : tail).trimEnd();
  return {prefix,suffix:tail.slice(value.length)};
}

export async function readCp2kEditableProject(path,read,{allowUnresolved=false}={}) {
  const documents=new Map(), positions=new Map(), fields=[], stack=[], records=[], directives=[];
  const base=path.slice(0,path.lastIndexOf('/')+1);
  const main=path.slice(base.length);
  let expanded,error,errorAt;
  try {expanded=await expandCp2kInput(path,read,{
    onFile(file,text) {
      const name=file.slice(base.length);
      if (!file.startsWith(base) || !cp2kArchivePath(name)) throw Error('输入包含无法安全写入项目包的路径。');
      const alias=[...documents.keys()].find(key=>key.toLowerCase()===name.toLowerCase());
      if (alias && alias!==name) throw Error('项目包含仅大小写不同的文件路径。');
      documents.set(name,text);
    },
    onDirective(row) {
      const location=({file,index})=>({file:file.slice(base.length),index});
      directives.push({...row,offset:records.length,...location(row),source:row.source && location(row.source),target:row.target?.slice(base.length)});
    },
    onLine({file,index,raw,expanded}) {
      const [first,...args]=expanded.split(/\s+/);
      const key=first.toUpperCase();
      const name=file.slice(base.length), id=name+'\t'+index;
      positions.set(id,(positions.get(id) ?? 0)+1);
      records.push({id,name,index,raw,expanded,key});
      if (key==='&END') {stack.pop();return;}
      if (key.startsWith('&')) {stack.push({key:key.slice(1),label:args[0]});return;}
      const scope=stack.map(part=>part.key).join('/');
      const validate=forms.get(scope)?.[key];
      const parts=editableLine(raw);
      if (!validate || !parts || !args.length || expanded.endsWith('\\')) return;
      fields.push({id,name,index,key,section:stack.map(part=>part.key+(part.key==='KIND' ? ' '+part.label : '')).join(' / '),
        value:args.join(' '),parts,validate});
    }
  });} catch(issue) {
    if (!allowUnresolved || !documents.has(main)) throw issue;
    error=issue.message;
    if (issue.cp2kSource) errorAt={name:issue.cp2kSource.file.slice(base.length),index:issue.cp2kSource.index};
  }
  return {path,base,main,expanded,documents,records,positions,error,errorAt,directives,
    fields:error ? [] : fields.filter(row=>positions.get(row.id)===1)};
}

export function patchCp2kProject(project,edits) {
  const byFile=new Map(), changes=[];
  for (const row of project.fields) {
    if (!edits.has(row.id)) continue;
    const value=String(edits.get(row.id)).trim();
    if (value===row.value) continue;
    if (/[#!$\x00-\x1f]/.test(value) || !row.validate(value)) throw Error(row.key+' 的值格式无效。');
    if (!byFile.has(row.name)) byFile.set(row.name,new Map());
    byFile.get(row.name).set(row.index,row.parts.prefix+value+row.parts.suffix);
    changes.push({...row,to:value});
  }
  const files=[...project.documents].map(([name,text])=>{
    const replacements=byFile.get(name);
    if (!replacements) return {name,text};
    const segments=text.split(/(\r\n|\n|\r)/);
    for (const [index,line] of replacements) segments[index*2]=line;
    return {name,text:segments.join('')};
  });
  return {files,changes};
}

// Keep the original source spelling. Only TOPOLOGY accepts COORD_FILE as a
// filename, and a COORD row can use either spelling as an atom label.
export function cp2kDependencyKey(key,section) {
  if (key==='COORD_FILE') return section==='TOPOLOGY' ? 'COORD_FILE_NAME' : undefined;
  if (key==='COORD_FILE_NAME' && section==='COORD') return;
  return key;
}

export function cp2kDependencies(text,{detailed=false}={}) {
  // Pass the preprocessed input when includes and variables are already resolved.
  const matches=text.matchAll(/^[ \t\uFEFF]*(?:&(\w[\w-]*)\b|(BASIS_SET_FILE_NAME|POTENTIAL_FILE_NAME|PARAMETER_FILE_NAME|T_C_G_DATA|COORD_FILE_NAME|COORD_FILE|CELL_FILE_NAME|RESTART_FILE_NAME|WFN_RESTART_FILE_NAME)[ \t]+([^\r\n]+))/gim);
  const dataKeys=new Set(['BASIS_SET_FILE_NAME','POTENTIAL_FILE_NAME','PARAMETER_FILE_NAME','T_C_G_DATA']);
  const stack=[],dependencies=new Map();
  for (const [line,section,raw,argument] of matches) {
    if (section) {
      if (section.toUpperCase()==='END') stack.pop();
      else stack.push(section.toUpperCase());
      continue;
    }
    const key=cp2kDependencyKey(raw.toUpperCase(),stack.at(-1));
    if (!key) continue;
    const literal=cp2kFileMode(stack.at(-1),key);
    const [,a,b,c]=literal ? [] : /^(?:"([^"]+)"|'([^']+)'|([^\s!#"'][^\s!#]*))/.exec(argument) ?? [];
    const value=literal ? cp2kFileArgument(line) : a ?? b ?? c, data=dataKeys.has(key);
    if (!value) continue;
    dependencies.set(detailed ? key+':'+value : (data ? 'data:' : 'file:')+value,
      detailed ? {key,value,data} : {value,data});
  }
  return [...dependencies.values()];
}

export function checkedCp2kPath(value,label) {
  if (typeof value!=='string' || !value.trim() || value!==value.trim() || value.length>1024 || !file(value))
    throw Error('请输入有效的'+label+'。');
  return value;
}

export const colvarTypes={DISTANCE:2,ANGLE:3,TORSION:4};
export function cp2kMeasure(frame,type,indices) {
  if (indices.length!==colvarTypes[type] || new Set(indices).size!==indices.length ||
      indices.some(i=>!Number.isSafeInteger(i) || !frame.atoms[i])) throw Error('请依次选择所需的不同原子。');
  const [a,b,c,d]=measurementPoints(frame,indices,true) ?? [];
  if (!b) throw Error('无法为此晶胞计算最小镜像。');
  const left=sub(a,b);
  if (!(norm(left)>1e-10)) throw Error('所选原子的位置重合。');
  if (type==='DISTANCE') return norm(left);
  const mid=sub(c,b);
  if (!(norm(mid)>1e-10)) throw Error('所选原子的位置重合。');
  if (type==='ANGLE') return Math.atan2(norm(cross(left,mid)),dot(left,mid))*180/Math.PI;
  const first=cross(left,mid), last=cross(sub(d,c),mid);
  if (!(norm(first)>1e-10 && norm(last)>1e-10)) throw Error('所选原子无法定义二面角。');
  return Math.atan2(dot(cross(first,last),mid)/norm(mid),dot(first,last))*180/Math.PI;
}

export function cp2kCollectiveText(frame,items) {
  const definitions=[], constraints=[];
  for (const [index,item] of items.entries()) {
    const {type,indices,target,spring}=item;
    cp2kMeasure(frame,type,indices);
    const [min,max]=type==='DISTANCE' ? [1e-8,1e5] : type==='ANGLE' ? [0,180] : [-180,180];
    if (target==='' || !Number.isFinite(+target) || +target<min || +target>max)
      throw Error('集体变量 '+(index+1)+' 的目标值须在 '+min+' 到 '+max+' 之间。');
    if (spring!=='' && (!Number.isFinite(+spring) || !(+spring>0))) throw Error('谐和约束的 K 需为正数。');
    definitions.push('&COLVAR','  &'+type,'    ATOMS '+indices.map(i=>i+1).join(' '),'  &END '+type,'&END COLVAR');
    // TARGET is dimensionless to the generic keyword parser. Convert into CP2K internal units explicitly.
    const value=Number(target)*(type==='DISTANCE' ? 1/.529177210903 : Math.PI/180);
    constraints.push('&COLLECTIVE','  INTERMOLECULAR TRUE','  COLVAR '+(index+1),'  TARGET '+Number(value.toPrecision(13)),
      ...(spring==='' ? [] : ['  &RESTRAINT','    K '+Number(spring),'  &END RESTRAINT']),'&END COLLECTIVE');
  }
  return {definitions,constraints};
}

export function parseCp2kScan(cutoffs,relative,kpoints,eps) {
  const numeric=(raw,integer=false)=>[...new Set(raw.trim().split(/[\s,，]+/).filter(Boolean).map(text=>{
    const value=real(text);
    if (!Number.isFinite(value) || value<=0 || integer && !Number.isInteger(value)) throw Error('扫描列表中含无效的正数。');
    return value;
  }))];
  const mesh=[...new Set(kpoints.trim().split(/[\s,，]+/).filter(Boolean).map(word=>{
    if (!/^[1-9]\d*[x×][1-9]\d*[x×][1-9]\d*$/i.test(word)) throw Error('k 点扫描请填写 2x2x2 这样的网格。');
    const normalized=word.toLowerCase().replaceAll('×','x');
    if (normalized.split('x').some(n=>!Number.isSafeInteger(+n) || +n>64)) throw Error('k 点网格的每个方向须为 1–64。');
    return normalized;
  }))].map(word=>word.split('x').map(Number));
  return {cutoff:numeric(cutoffs),relativeCutoff:numeric(relative),kpoints:mesh,epsScf:numeric(eps)};
}

export function cp2kScanCases(options,scan) {
  if (!Object.values(scan).some(values=>values.length)) throw Error('至少填写一项扫描参数。');
  const values=key=>scan[key].length ? scan[key] : [options[key]];
  const count=Object.keys(scan).reduce((n,key)=>n*values(key).length,1);
  if (count>48) throw Error('每次扫描最多生成 48 个算例。');
  if (!['ENERGY','ENERGY_FORCE'].includes(options.run)) throw Error('扫描时请选择单点计算。');
  const cases=[];
  for (const cutoff of values('cutoff')) for (const relativeCutoff of values('relativeCutoff'))
    for (const kpoints of values('kpoints')) for (const epsScf of values('epsScf')) {
      const id='case-'+String(cases.length+1).padStart(3,'0');
      const project=options.project.slice(0,54)+'-'+id;
      cases.push({id,project,cutoff:+cutoff,relativeCutoff:+relativeCutoff,kpoints:kpoints.map(Number),epsScf:+epsScf,
        input:id+'/input.inp',output:id+'/cp2k.out'});
    }
  return cases;
}

export function validateScanManifest(manifest) {
  if (manifest?.format!=='RemoteDrive-Term CP2K scan v1' || !Array.isArray(manifest.cases) ||
      !manifest.cases.length || manifest.cases.length>48) throw Error('请选择生成器导出的 scan.json。');
  const ids=new Set(), projects=new Set();
  for (const row of manifest.cases) {
    if (typeof row?.id!=='string' || !/^case-\d{3}$/.test(row.id) || ids.has(row.id) ||
        typeof row.project!=='string' || !/^[A-Za-z0-9_.-]{1,64}$/.test(row.project) || projects.has(row.project) ||
        row.output!==row.id+'/cp2k.out' || ![row.cutoff,row.relativeCutoff,row.epsScf].every(n=>Number.isFinite(n) && n>0) ||
        !Array.isArray(row.kpoints) || row.kpoints.length!==3 || !row.kpoints.every(n=>Number.isSafeInteger(n) && n>=1 && n<=64))
      throw Error('扫描清单中有无效的算例配置。');
    ids.add(row.id);projects.add(row.project);
  }
  return manifest.cases;
}
