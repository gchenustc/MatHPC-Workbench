import {makeRemoteRangeReader} from './input-reader.mjs';
import {validBasename} from './calculation-source.mjs';

// Use the existing server or local workspace capability; the caller supplies a
// directory entry, never an arbitrary host path. Close the lease on every exit.
export async function readScienceFile(api,folder,name,signal,{limit=12*1024*1024,progress,binary=false}={}){
    if(!validBasename(name))throw Error('文件名无效。');
    const request={server:api.server,path:api.join(folder,name),noRecent:true};
    const owner={};
    try{
        signal.throwIfAborted();
        const stat=await api.rpc('structureStat',request,signal);
        owner.sourceToken=stat.source;
        const size=stat.size;
        if(!Number.isSafeInteger(size)||size<=0)throw Error('源文件为空或大小无效。');
        if(size>limit)throw Error('文件超出读取上限。'+' '+Math.round(limit/1048576)+' MiB');
        const read=makeRemoteRangeReader(api.rpc,request,stat,owner,signal);
        const decoder=new TextDecoder(),pieces=[];
        const bytes=binary?new Uint8Array(size):null;
        for(let start=0;start<size;){
            const length=Math.min(1048576,size-start);
            const part=new Uint8Array(await read(start,length));
            signal.throwIfAborted();
            if(part.byteLength!==length)throw Error('文件未读完整，请刷新后重试。');
            if(binary)bytes.set(part,start);
            else{
                if(part.includes(0))throw Error('请选择纯文本文件。');
                pieces.push(decoder.decode(part,{stream:true}));
            }
            start+=length;progress?.(start/size);
        }
        return binary?bytes:pieces.join('')+decoder.decode();
    }finally{
        if(owner.sourceToken)await api.rpc('structureClose',{source:owner.sourceToken}).catch(()=>{});
    }
}
export async function scienceEntries(api,folder,signal){
    const {entries=[],truncated}=await api.rpc('list',{server:api.server,path:folder,noRecent:true,nocache:true},signal);
    signal.throwIfAborted();
    return {files:entries.filter(e=>!e.dir && !e.link && validBasename(e.name)),directories:entries.filter(e=>e.dir&&!e.link&&validBasename(e.name)).map(e=>e.name),truncated};
}

export async function parseScienceFile(api,name,kind,signal,options={}){
    const bytes=await readScienceFile(api,api.folder,name,signal,{limit:options.limit??96*1048576,
        binary:true,progress:options.progress});
    signal.throwIfAborted();
    options.progress?.(1);
    const worker=new Worker(new URL('./science-worker.mjs',import.meta.url),{type:'module'});
    let abort;
    try{
        return await new Promise((resolve,reject)=>{
            abort=()=>reject(signal.reason);
            signal.addEventListener('abort',abort,{once:true});
            worker.onmessage=({data})=>{
                if(data.error)reject(Object.assign(Error(data.error),{issue:data.issue,subject:data.subject}));
                else resolve(data.result);
            };
            worker.onerror=worker.onmessageerror=()=>reject(Error('分析线程无法启动或已退出。'));
            worker.postMessage({kind,bytes,options:options.parse||{}},[bytes.buffer]);
        });
    }finally{
        signal.removeEventListener('abort',abort);
        worker.terminate();
    }
}
