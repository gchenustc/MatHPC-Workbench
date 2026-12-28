import {sourceFor as officialSource,sources} from './potential-sources.mjs';
import {digestOf,restoreCustom,isCustomId,demand} from './potential-custom-data.mjs';

const descriptorKey=id=>'user@'+id;
let custom=new Map();
export function storedSource(id){
  if(!isCustomId(id))return officialSource(id);
  const d=custom.get(id);
  demand(d,'未找到该自定义势版本，请重新导入原文件。','This custom revision is missing. Import the original file again.');
  return d;
}
const sourceFor=storedSource;
export async function useCustomSources(entries){
  const next=new Map(entries.map(raw=>{
    const d=restoreCustom(raw);
    return [d.id,d];
  }));
  if(!custom.size&&!next.size)return;
  const {setCustomModels}=await import('./energy-calculator.mjs');
  custom=next;
  setCustomModels([...next.values()]);
}

// The UI and its workers share the same fixed application origin. A digest
// identifies one immutable version, irrespective of names or install order.
const dbName='rdt-potential-files-v1';
const fileId=source=>source.id+'@'+source.sha256;
// One verified blob can carry several prediction heads. Keep a separate
// successful self-test record for each selectable head and share only bytes.
const contentId=source=>'file@'+source.sha256;
const shared=source=>Object.values(sources).some(other=>other.id!==source.id&&other.sha256===source.sha256);
export function installedBytes(ids){
  return [...new Map([...ids].map(id=>{const s=sourceFor(id);return [s.sha256,s.bytes];})).values()].reduce((a,b)=>a+b,0);
}
export function localSibling(ids,id){
  const s=sourceFor(id);
  return [...ids].find(other=>other!==id&&sourceFor(other).sha256===s.sha256);
}
export async function installedBlob(id){
  const s=sourceFor(id),key=fileId(s);
  return usingStore('readonly',store=>{
    const request=store.get(key),out={};
    request.onsuccess=()=>{
      const record=request.result;
      if(record instanceof Blob)out.result=record; // pre-sharing installations
      else if(record===contentId(s)){
        const blob=store.get(record);blob.onsuccess=()=>{out.result=blob.result;};
      }
    };
    return out;
  });
}
function failure(code,zh,en){return Object.assign(Error(zh),{code,english:en});}
function unavailable(){
  return failure('storage','无法访问本机模型库，请检查可用空间及本机存储。','Cannot access the local model library. Check disk space and storage access.');
}
async function usingStore(mode,run){
  if(!globalThis.indexedDB)throw unavailable();
  const db=await new Promise((resolve,reject)=>{
    const req=indexedDB.open(dbName,1);
    req.onupgradeneeded=()=>req.result.createObjectStore('versions');
    req.onsuccess=()=>resolve(req.result);
    req.onerror=req.onblocked=()=>reject(unavailable());
  });
  try{
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction('versions',mode),query=run(tx.objectStore('versions'));
      tx.oncomplete=()=>resolve(query.result);
      tx.onabort=()=>reject(unavailable());
    });
  }finally{db.close();}
}
export async function knownVersions(){
  // Only read keys while browsing. Opening a panel never reads tensor bytes.
  const {keys,entries}=await usingStore('readonly',store=>{
    const query=store.getAllKeys(),result={entries:[]};
    query.onsuccess=()=>{
      const keys=result.keys=new Set(query.result);
      for(const key of keys)if(typeof key==='string'&&key.startsWith('user@')&&isCustomId(key.slice(5))){
        const request=store.get(key);
        request.onsuccess=()=>{
          try{
            const d=restoreCustom(request.result);
            if(key===descriptorKey(d.id)&&keys.has(fileId(d)))result.entries.push(d);
          }catch{/* Damaged metadata cannot invalidate unrelated installations. */}
        };
      }
    };
    return {result};
  });
  await useCustomSources(entries);
  return new Set([...Object.values(sources),...entries].filter(s=>keys.has(fileId(s))).map(s=>s.id));
}
export async function forgetModel(id){
  const s=sourceFor(id),key=fileId(s);
  await usingStore('readwrite',store=>{
    const deleted=store.delete(key);
    if(s.local)store.delete(descriptorKey(id));
    if(shared(s)){
      const remaining=store.getAllKeys();
      remaining.onsuccess=()=>{
        if(!remaining.result.some(k=>k!==contentId(s)&&k.endsWith('@'+s.sha256)))store.delete(contentId(s));
      };
    }
    return deleted;
  });
}
export async function saveCustomModel(blob,receipt){
  const d=restoreCustom(receipt?.source??{});
  demand(blob instanceof Blob&&blob.size===d.bytes&&receipt.id===d.id&&receipt.sha256===d.sha256&&
    receipt.bytes===d.bytes&&Number.isFinite(receipt.residual)&&receipt.residual>=0&&
    (await digestOf(await blob.arrayBuffer()))===d.sha256,
    '文件与试算版本不一致，请重新选择。','File differs from the tested revision. Select it again.');
  await usingStore('readwrite',store=>{
    store.put(d,descriptorKey(d.id));
    return store.put(blob,fileId(d));
  });
  return d.id;
}
export async function saveModel(id,blob,receipt){
  const source=officialSource(id);
  if(receipt?.id!==id||receipt.sha256!==source.sha256||receipt.bytes!==source.bytes||blob.size!==source.bytes)
    throw failure('selftest','模型需要通过计算校验。','A calculation check is required.');
  await usingStore('readwrite',store=>{
    if(!shared(source))return store.put(blob,fileId(source));
    const key=contentId(source);
    store.put(blob,key);
    return store.put(key,fileId(source));
  });
}
export async function verifiedBytes(id,value){
  const source=sourceFor(id);
  const invalid=()=>failure('invalid','文件与所选版本不符，请检查文件名、大小和 SHA-256。','Wrong model file. Verify its name, size and SHA-256 for this version.');
  if((value?.size??value?.byteLength)!==source.bytes)throw invalid();
  const raw=value instanceof Blob?await value.arrayBuffer():value;
  const hex=await digestOf(raw);
  if(hex!==source.sha256)throw invalid();
  if(ArrayBuffer.isView(raw))return raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength);
  return raw;
}

// A fresh dedicated worker performs each acceptance run with the candidate
// file only. Production calls always reopen and verify the installed version.
let candidate;
export function setCandidate(id,blob){
  if(candidate||!(blob instanceof Blob)||blob.size!==sourceFor(id).bytes)throw failure('invalid','所选版本的文件大小不符。','File size does not match the selected version.');
  candidate={id,blob};
}
export async function readModelFile(id){
  const source=sourceFor(id);
  if(candidate?.id===id)return verifiedBytes(id,candidate.blob);
  if(import.meta.url.startsWith('file:')&&typeof process!=='undefined'&&process.versions?.node){
    // Development tests only. Production pages and workers run on loopback.
    const fs=await import('node:fs/promises');
    const fixture=process.env.RDT_MODEL_FIXTURES;
    const path=fixture?(await import('node:path')).join(fixture,source.local?id+'.dat':source.fixture):null;
    if(path&&await fs.stat(path).then(v=>v.isFile(),()=>false))
      return verifiedBytes(id,await fs.readFile(path));
    if(source.local)throw failure('missing','缺少本机试算文件。','Local model fixture missing.');
    return verifiedBytes(id,await fs.readFile(new URL('../../tools/fixtures/potentials/'+source.filename,import.meta.url)));
  }
  const value=await installedBlob(id);
  if(!value)throw failure('missing','先在势函数中心获取所选版本，再开始计算。','Get the selected version in the model library before calculating.');
  return verifiedBytes(id,value);
}
export async function readPackedFile(id){
  const text=new TextDecoder('utf-8',{fatal:true}).decode(await readModelFile(id));
  const elements=text.match(/^export const elements='([A-Za-z ]+)';$/m)?.[1];
  const packed=Array.from(text.matchAll(/^  '([a-zA-Z0-9+/=]+)',?$/gm),m=>m[1]).join('');
  if(!packed)throw failure('invalid','没有可用的模型数据。','Missing model data.');
  return {elements,packed};
}
