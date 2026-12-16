import {createCp2kIndexer,readCp2kAtoms,readCp2kGeometry,readCp2kScf} from './cp2k-output.mjs';
import {caseSignature,compareSnapshot,collectAnchorHashes} from './range-index-cache.mjs';

const pending=new Map(), blocks=new Map();
const blockLength=1024*1024;
let serial=0,size=0,indexer,known,lastData,parseKey,opening=false;
function fetchBytes(offset,length,digestOnly=false) {
  return new Promise((resolve,reject)=>{
    const chunk=++serial;
    pending.set(chunk,{resolve,reject});
    self.postMessage({chunk,offset,length,digestOnly});
  });
}
fetchBytes.prefixDigest=length=>fetchBytes(0,length,true);
function fetchBlock(block) {
  let reply=blocks.get(block);
  if (reply) { blocks.delete(block);blocks.set(block,reply);return reply; }
  const offset=block*blockLength, length=Math.min(blockLength,size-offset);
  reply=fetchBytes(offset,length).catch(error=>{if (blocks.get(block)===reply) blocks.delete(block);throw error;});
  blocks.set(block,reply);
  if (blocks.size>3) blocks.delete(blocks.keys().next().value);
  return reply;
}
async function read(offset,length) {
  const start=Math.floor(offset/blockLength), displacement=offset%blockLength;
  const first=await fetchBlock(start);
  if (displacement+length<=first.length) return first.subarray(displacement,displacement+length);
  const buffer=new Uint8Array(length);
  const begin=first.subarray(displacement);
  buffer.set(begin);
  buffer.set((await fetchBlock(start+1)).subarray(0,length-begin.length),begin.length);
  return buffer;
}
self.onmessage=async({data})=>{
  if ('chunk' in data) {
    const request=pending.get(data.chunk);
    if (!request) return;
    pending.delete(data.chunk);
    if (data.error) request.reject(Error(data.error));
    else request.resolve(new Uint8Array(data.buffer));
    return;
  }
  const {id,action}=data;
  try {
    let value;
    if (action==='open') {
      if (opening) throw Error('CP2K 文件正在读取。');
      opening=true;
      const oldSize=size;
      const snapshot={size:data.size,mtime:data.mtime};
      size=data.size;blocks.clear();
      try {
        // A byte-identical file can be explicitly re-opened in a different
        // role or unit. Never reuse a position/force/velocity interpretation.
        const key=JSON.stringify([data.format ?? 'auto',data.forceUnit ?? 'unknown',data.velocityUnit ?? 'unknown']);
        const mode=known && parseKey!==key ? 'replace' : await compareSnapshot(known,snapshot,fetchBytes);
        parseKey=key;
        if (mode!=='cached') {
          if (mode!=='append' || !indexer) indexer=createCp2kIndexer(data);
          lastData=await indexer.scan({...snapshot,read:fetchBytes,
            progress:(loaded,total)=>self.postMessage({progress:{loaded,total}}),
            report:data.report ? value=>self.postMessage({indexing:{data:value,mode}}) : undefined});
          const anchors=await collectAnchorHashes(fetchBytes,size,indexer.offset).catch(()=>[]);
          known={...snapshot,anchors};
        }
        value={data:lastData,mode,caseSignature:await caseSignature(known.anchors),signature:known.anchors.map(anchor=>anchor.hash).join(':')};
      } catch(error) {
        indexer=known=undefined;
        size=oldSize;blocks.clear();throw error;
      } finally {opening=false;}
    } else if (lastData?.kind==='velocity-xyz' && (
      action==='geometry' || action==='atoms' && data.ref?.kind!=='velocity-xyz' ||
      action==='atom-series' && data.refs.some(ref=>ref && ref.kind!=='velocity-xyz'))) {
      throw Error('速度不是坐标。');
    } else if (action==='atoms') value=await readCp2kAtoms(read,data.ref,data.atom,{all:data.all===true});
    else if (action==='geometry') value=await readCp2kGeometry(read,data.ref);
    else if (action==='scf') value=await readCp2kScf(read,data.refs);
    else if (action==='atom-series') {
      const orderCache=new Map();
      value=[];
      for (const [index,ref] of data.refs.entries()) {
        value.push(ref && (await readCp2kAtoms(read,ref,data.atom,{orderCache}))[0]);
        if (index%30===0) self.postMessage({analysis:{id,loaded:index+1,total:data.refs.length}});
      }
    } else throw Error('未知的 CP2K 分析请求。');
    self.postMessage({id,value});
  } catch (error) {self.postMessage({id,error:String(error.message || error)});}
};
