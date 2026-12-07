import {makeRemoteRangeReader} from './input-reader.mjs';
import {collectAnchorHashes,compareSnapshot} from './range-index-cache.mjs';

const chunkSize=1024*1024;
const maxLog=64*chunkSize;

/** Keep a stable snapshot and re-read the unterminated tail when bytes append. */
export async function readLammpsLog({rpc,server,path,signal,previous,progress}) {
    const request={server,path,lammpsLive:true};
    const snapshot=await rpc('structureStat',request,signal);
    const owner={sourceToken:snapshot.source};
    try {
        signal.throwIfAborted();
        if (!Number.isSafeInteger(snapshot.size) || snapshot.size<0 || snapshot.size>maxLog)
            throw new RangeError('LAMMPS 日志单次分析上限为 64 MiB。');
        const read=makeRemoteRangeReader(rpc,request,snapshot,owner,signal,{allowGrowth:true});
        const mode=await compareSnapshot(previous,snapshot,read);
        if (mode==='cached') {progress?.(snapshot.size,snapshot.size);return {...previous,mode};}
        const append=mode==='append';
        const start=append ? previous.completeBytes : 0;
        const pieces=append ? [previous.text.slice(0,previous.completeChars)] : [];
        const decoder=new TextDecoder();
        let completeBytes=start;
        progress?.(start,snapshot.size);
        for (let pos=start;pos<snapshot.size;) {
            const size=Math.min(chunkSize,snapshot.size-pos);
            const bytes=new Uint8Array(await read(pos,size));
            signal.throwIfAborted();
            if (bytes.includes(0)) throw new Error('请选择文本 LAMMPS 日志。');
            const boundary=Math.max(bytes.lastIndexOf(10),bytes.lastIndexOf(13));
            if (boundary>=0) completeBytes=pos+boundary+1;
            pieces.push(decoder.decode(bytes,{stream:true}));
            pos+=bytes.length;
            progress?.(pos,snapshot.size);
        }
        pieces.push(decoder.decode());
        const text=pieces.join('');
        const completeChars=Math.max(text.lastIndexOf('\n'),text.lastIndexOf('\r'))+1;
        const anchors=await collectAnchorHashes(read,snapshot.size,completeBytes);
        signal.throwIfAborted();
        return {text,completeBytes,completeChars,size:snapshot.size,mtime:snapshot.mtime,anchors,mode};
    } finally {
        if (owner.sourceToken) void rpc('structureClose',{source:owner.sourceToken}).catch(()=>{});
    }
}
