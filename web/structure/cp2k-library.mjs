import {cp2kKindLibraries,parseCp2kInputTree} from './cp2k-input.mjs';
import {cp2kGridAdvice} from './cp2k-delivery.mjs';

const fields=(node,key)=>(node?.rows ?? []).filter(([name])=>name.toUpperCase()===key).map(row=>row.slice(1));
const child=(node,name)=>node?.sections.find(section=>section.name===name);
const token=/^[A-Za-z0-9][A-Za-z0-9_.+*(),\/-]{0,119}$/;
const usablePath=path=>path && path.length<=1024 && !/[\x00-\x1f\x7f]/.test(path);
const valenceTag=name=>Number(/-q(\d+)$/i.exec(name ?? '')?.[1]) || undefined;
const basisRole=type=>({ORB:'orbital',ORBITAL:'orbital',AUX_FIT:'auxiliary'})[type] ?? type;
const enabled=value=>/^(?:T|TRUE|YES|ON|1|\.TRUE\.)$/i.test(value ?? 'TRUE');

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
    if (/^NONE$/i.test(name) || role==='potential' && /^(?:ALL|ALL_ELECTRON)$/i.test(name))
      return {...record,state:'built-in'};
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
    if (hf && Number((fields(hf,'FRACTION').at(-1)?.[0] ?? '1').replace(/[dD]/g,'e'))!==0) needsLibint=true;
    const basis=[...new Set(fields(dft,'BASIS_SET_FILE_NAME').map(row=>row[0]))];
    const potential=fields(dft,'POTENTIAL_FILE_NAME').at(-1)?.[0] || 'POTENTIAL';
    const auxiliary=child(dft,'AUXILIARY_DENSITY_MATRIX_METHOD');
    for (const kind of system.sections.filter(node=>node.name==='KIND')) {
      const name=kind.args[0] ?? '—';
      const {element,bases,potentialName,potentialFile}=cp2kKindLibraries(kind);
      const basisFiles=basis.length ? basis : ['BASIS_SET'];
      const rows=bases.map(base=>entry(basisRole(base.type),element,base.name,basisFiles));
      for (const inline of kind.sections.filter(node=>node.name==='BASIS'))
        rows.push({role:basisRole(inline.args[0]?.toUpperCase() ?? 'ORB'),name:inline.rows[0]?.[1],state:'inline'});
      if (!rows.some(row=>row.role==='orbital')) rows.push(entry('orbital',element,undefined,basisFiles));
      if (auxiliary && !rows.some(row=>row.role==='auxiliary')) rows.push(entry('auxiliary',element,undefined,basisFiles));
      const inlinePotential=child(kind,'POTENTIAL');
      const noPotential=['GHOST','FLOATING_BASIS_CENTER'].some(flag=>fields(kind,flag).some(args=>enabled(args[0])));
      rows.push(noPotential ? {role:'potential',state:'built-in'} :
        inlinePotential ? {role:'potential',name:potentialName ?? inlinePotential.rows[0]?.[1],state:'inline'} :
          entry('potential',element,potentialName,[potentialFile ?? potential]));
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
    const advice=potential && orbital.length===1 && rows.filter(row=>row.role==='orbital').length===1 ? cp2kGridAdvice([{...kind,basis:orbital[0].canonical,
      potential:potential.canonical,valence:potential.valence}]).rows[0] : undefined;
    return {...kind,rows,mismatch,advice};
  });
}
