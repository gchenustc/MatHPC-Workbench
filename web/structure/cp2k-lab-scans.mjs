import {insist,requireName} from './cp2k-lab-source.mjs';
import {cp2kProbeTables} from './cp2k-output.mjs';

const encoder=new TextEncoder();
export async function digest(text) {
  insist(globalThis.crypto?.subtle,'需要本地安全上下文才能核对文件摘要。','Use a secure local context to verify file digests.');
  const bytes=await crypto.subtle.digest('SHA-256',encoder.encode(text));
  return [...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,'0')).join('');
}
export const gridName=name=>{
  const m=/^C(\d+(?:\.\d+)?)_R(\d+(?:\.\d+)?)(?:\.(?:out|log|txt))?$/i.exec(name);
  insist(m&&+m[1]>0&&+m[2]>0,'请按 C350_R50.out 命名 '+name,'Name each log C350_R50.out · '+name);
  return 'C'+Number(m[1])+'_R'+Number(m[2]);
};
export async function gridRecord(f){
  const id=gridName(f.name),probe=cp2kProbeTables(f.text),hash=await digest(f.text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n'));
  const {grid,resolution,conditions,energy,single,seconds,peak,geometry,cell,forces,stress}=probe;
  return {name:f.name,id,hash,size:f.size,run:{grid,resolution,conditions,energy,single,seconds,peak,geometry,cell,forces,stress,hash}};
}
export function mergeScans(a,b) {
  const records=[...new Map([...a,...b].map(x=>[x.id+'/'+x.hash,x])).values()];
  insist(records.length<=1200,'结果过多，请移除旧批次。','Remove older batches before adding more results.');
  const runs=new Map(),conflicts=new Set();
  for(const r of records){
    if(runs.has(r.id))conflicts.add(r.id);
    runs.set(r.id,r.run);
  }
  for(const id of conflicts)runs.set(id,{conflict:true});
  return {records,runs,conflicts};
}
export function scanOptions(form) {
  return Object.fromEntries(['xs','ys','energy','force','stress','factor'].map(k=>[k,String(form[k]??'')]));
}
const projectText=p=>JSON.stringify([...p.files].sort(([a],[b])=>a<b?-1:a>b?1:0));
export async function scanCheckpoint(p,form,records){
  const project=await digest(projectText(p));
  const payload={format:'MatHPC.grid.1',project,options:scanOptions(form),records};
  return JSON.stringify({...payload,checksum:await digest(JSON.stringify(payload))})+'\n';
}
export async function restoreCheckpoint(p,text) {
  const bad=()=>insist(false,'检查点损坏或不适用。','Invalid or incompatible checkpoint.');
  let parsed;
  try{parsed=JSON.parse(text);}catch{return bad();}
  if(!parsed||parsed.format!=='MatHPC.grid.1'||!Array.isArray(parsed.records)||parsed.records.length>1200)return bad();
  const {checksum,...payload}=parsed;
  if(checksum!==await digest(JSON.stringify(payload)))return bad();
  insist(payload.project===await digest(projectText(p)),'检查点与当前项目内容不同。','Checkpoint belongs to a different project revision.');
  const vector=v=>v?.length===3&&Array.isArray(v)&&v.every(Number.isFinite);
  const matrix=v=>Array.isArray(v)&&v.length===3&&v.every(vector);
  for(const r of payload.records){
    const q=r?.run;
    if(!q||typeof q.single!=='boolean'||typeof r.name!=='string'||gridName(r.name)!==r.id||
        !/^[\da-f]{64}$/.test(r.hash)||r.hash!==q.hash||!q.grid||!q.conditions||!q.resolution||
        !Array.isArray(q.geometry)||!Array.isArray(q.forces)||!Array.isArray(q.cell)||
        (q.geometry.length&&(!matrix(q.cell)||q.geometry.some((a,i)=>a?.id!==i+1||!vector(a.position))))||
        q.forces.some(a=>!vector(a?.vector))||(q.stress&&!matrix(q.stress))||
        (q.single&&!Number.isFinite(q.energy)))return bad();
  }
  if(!payload.options||Object.values(scanOptions(payload.options)).some(v=>v.length>1000))return bad();
  return {options:scanOptions(payload.options),records:payload.records};
}
// Volumes contain whole cases. No slice of a project is silently omitted.
export function volumes(sets,{limit=1400,bytes=56*1024**2,cases=120}={}){
  const parts=[],seen=new Set();
  let current=new Map(),total=0,count=0;
  for(const [dir,files] of sets){
    const entries=[...files].map(([name,text])=>{
      const path=requireName((dir?dir+'/':'')+name),key=path.toLowerCase();
      insist(!seen.has(key)&&typeof text==='string','不允许同名文件或非文本文件。','Duplicate filename or non-text file.');
      seen.add(key);
      return [path,text];
    });
    const size=entries.reduce((n,[path,text])=>n+encoder.encode(text).length+encoder.encode(path).length*2+100,0);
    insist(size<=bytes&&entries.length<=limit,'单个算例超出 ZIP 限制。','A single case exceeds ZIP limits.');
    if(current.size&&(total+size>bytes||current.size+entries.length>limit||count>=cases)){
      parts.push(current);current=new Map();total=0;count=0;
    }
    for(const [path,text] of entries)current.set(path,text);
    total+=size;count++;
  }
  if(current.size)parts.push(current);
  return parts;
}
