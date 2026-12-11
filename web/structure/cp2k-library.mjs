import {parseCp2kInputTree} from './cp2k-input.mjs';
import {cp2kGridAdvice} from './cp2k-delivery.mjs';
import {elementStyle} from './visual/elements.mjs';

const fields=(node,key)=>(node?.rows ?? []).filter(([name])=>name.toUpperCase()===key).map(row=>row.slice(1));
const child=(node,name)=>node?.sections.find(section=>section.name===name);
const token=/^[A-Za-z0-9][A-Za-z0-9_.+*(),\/-]{0,119}$/;
const usablePath=path=>path && path.length<=1024 && !/[\x00-\x1f\x7f]/.test(path);
const valenceTag=name=>Number(/-q(\d+)$/i.exec(name ?? '')?.[1]) || undefined;

export function cp2kLibraryPlan(source) {
  let tree;
  try {tree=parseCp2kInputTree(source);}
  catch {return {kinds:[],checks:[],note:'输入区块有待修正，KIND 库检查尚未执行。'};}
  if (tree.warnings.length) return {kinds:[],checks:[],note:'输入仍含未展开的包含文件或变量，KIND 库检查需要展开后的输入。'};
  const kinds=[],checks=[],seen=new Map();
  let needsLibint=false;
  function entry(role,element,name,files) {
    const record={role,name};
    if (!name) return {...record,state:'unspecified'};
    if (/^(?:ALL|ALL_ELECTRON|NONE)$/i.test(name) && role==='potential') return {...record,state:'built-in'};
    if (!element || !token.test(name) || files.some(value=>!usablePath(value))) return {...record,state:'unknown'};
    const request={type:role==='potential' ? 'potential' : 'basis',element,name,files};
    const key=JSON.stringify(request);
    if (!seen.has(key)) {seen.set(key,checks.length);checks.push(request);}
    return {...record,index:seen.get(key)};
  }
  const forceEvals=tree.root.sections.filter(node=>node.name==='FORCE_EVAL');
  for (const [i,force] of forceEvals.entries()) {
    const method=fields(force,'METHOD').at(-1)?.[0] ?? 'QUICKSTEP';
    if (!/^(?:QS|QUICKSTEP)$/i.test(method)) continue;
    const dft=child(force,'DFT'), system=child(force,'SUBSYS');
    if (!dft || !system) continue;
    const hf=child(child(dft,'XC'),'HF');
    if (hf && Number(fields(hf,'FRACTION').at(-1)?.[0] ?? 1)!==0) needsLibint=true;
    const basis=[...new Set(fields(dft,'BASIS_SET_FILE_NAME').map(row=>row[0]))];
    const potential=fields(dft,'POTENTIAL_FILE_NAME').at(-1)?.[0] || 'POTENTIAL';
    const auxiliary=child(dft,'AUXILIARY_DENSITY_MATRIX_METHOD');
    for (const kind of system.sections.filter(node=>node.name==='KIND')) {
      const name=kind.args[0] ?? '—';
      const symbol=fields(kind,'ELEMENT').at(-1)?.[0] ?? name;
      const candidate=symbol[0]?.toUpperCase()+symbol.slice(1).toLowerCase();
      const element=/^[A-Z][a-z]?$/.test(candidate) && elementStyle(candidate).covalent!=null ? candidate : undefined;
      const entries=fields(kind,'BASIS_SET').map(row=>row.length===1 ? ['orbital',row[0]] :
        [row[0]?.toUpperCase()==='AUX_FIT' ? 'auxiliary' : row[0]?.toUpperCase()==='ORB' ? 'orbital' : row[0],row.length===2 ? row[1] : undefined]);
      if (!entries.some(([role])=>role==='orbital')) entries.push(['orbital',undefined]);
      if (auxiliary && !entries.some(([role])=>role==='auxiliary')) entries.push(['auxiliary',undefined]);
      const basisFiles=basis.length ? basis : ['BASIS_SET'];
      const rows=[...entries.map(([role,value])=>entry(role,element,value,basisFiles)),
        entry('potential',element,fields(kind,'POTENTIAL').at(-1)?.[0],[potential])];
      kinds.push({name,element,force:i+1,rows});
    }
  }
  const size=checks.reduce((sum,check)=>sum+check.files.reduce((n,file)=>n+file.length+8,0)+check.name.length+40,0);
  if (checks.length>96 || checks.some(check=>check.files.length>12) || size>24_000)
    return {kinds:[],checks:[],note:'KIND 库检查超出单次范围，请分别预检子项目。'};
  return {kinds,checks,needsLibint,note:kinds.length ? '' : '当前输入没有可检查的显式 Quickstep KIND。'};
}

export function cp2kLibintStatus(text) {
  const flags=/^[ \t]*cp2kflags:[ \t]*(.*)$/im.exec(text)?.[1];
  return flags===undefined ? 'unknown' : /(?:^|\s)libint(?:\s|$)/i.test(flags) ? 'ok' : 'unavailable';
}

export function cp2kLibraryResults(text,plan) {
  const responses=new Map();
  for (const line of text.split(/\r?\n/)) {
    const match=/^RDT_LIB_(\d+)=(ok|missing-file|missing-entry|unknown|duplicate|malformed)(?:\t(\d+)\t([^\t]+)\t(\d+|-)\t([^\t]+))?$/.exec(line);
    if (!match) continue;
    const [,index,state,row,canonical,q,path]=match;
    if (!plan.checks[Number(index)]) continue;
    if (responses.has(Number(index)) || (['ok','duplicate','malformed'].includes(state) && !row))
      responses.set(Number(index),{state:'unknown'});
    else responses.set(Number(index),{state,line:row && Number(row),canonical,valence:Number(q) || undefined,path});
  }
  return plan.kinds.map(kind=>{
    const rows=kind.rows.map(row=>({...row,...(row.state ? {} : responses.get(row.index) ?? {state:'unknown'})}));
    const potential=rows.find(row=>row.role==='potential' && row.state==='ok');
    const orbital=rows.filter(row=>row.role==='orbital' && row.state==='ok');
    const mismatch=Boolean(potential?.valence && rows.some(row=>row.role!=='potential' && row.state==='ok' &&
      (row.valence ?? valenceTag(row.name)) && (row.valence ?? valenceTag(row.name))!==potential.valence));
    const advice=potential && orbital.length===1 ? cp2kGridAdvice([{...kind,basis:orbital[0].canonical,
      potential:potential.canonical,valence:potential.valence}]).rows[0] : undefined;
    return {...kind,rows,mismatch,advice};
  });
}
