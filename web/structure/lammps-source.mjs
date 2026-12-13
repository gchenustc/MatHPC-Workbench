import {makeRemoteRangeReader} from './input-reader.mjs';
import {caseSignature,collectAnchorHashes,compareSnapshot} from './range-index-cache.mjs';
import {createThermoParser} from './lammps-thermo.mjs';

const chunkSize=1024*1024;
const maxLine=4*chunkSize;
const join=(left,right)=>{
    if (!left.length) return right;
    const bytes=new Uint8Array(left.length+right.length);
    bytes.set(left);bytes.set(right,left.length);
    return bytes;
};
const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).join(',');
// Keep the stored preference bounded even when a server uses per-block hashes.
const stampFor=async (size,anchors)=>({size,digest:await hash(new TextEncoder().encode(JSON.stringify(anchors)))});
async function matchesStamp(saved,current,read) {
    if (!saved || !Number.isSafeInteger(saved.size) || saved.size<1 || saved.size>current.size ||
        typeof saved.digest!=='string') return false;
    const prefix=saved.size===current.size ? current : await stampFor(saved.size,await collectAnchorHashes(read,saved.size));
    return saved.digest===prefix.digest;
}
const yieldTask=()=>globalThis.scheduler?.yield?.() ?? new Promise(resolve=>setTimeout(resolve,0));
const decode=(bytes,offset)=>new TextDecoder('utf-8',{ignoreBOM:offset>0}).decode(bytes);

// Reopen just the pages for the requested source lines. A remote file may
// since have grown or been replaced, so verify the bytes that supplied a row.
function sourceReader(rpc,request,pages) {
    return async (first,last,signal)=>{
        const snapshot=await rpc('structureStat',request,signal);
        const owner={sourceToken:snapshot.source};
        try {
            const read=makeRemoteRangeReader(rpc,request,snapshot,owner,signal,{allowGrowth:true});
            const result=[];
            for (const page of pages) {
                if (page.line>last) break;
                if (page.line+page.count<=first) continue;
                const end=page.offset+page.length;
                const changed=()=>Error('日志原文已变化，请完整重读。');
                if (snapshot.size<end) throw changed();
                const bytes=new Uint8Array(page.length);
                for (let offset=page.offset;offset<end;offset+=chunkSize) {
                    const block=await read(offset,Math.min(chunkSize,end-offset));
                    bytes.set(new Uint8Array(block),offset-page.offset);
                }
                if (page.hash!==await hash(bytes)) throw changed();
                const lines=decode(bytes,page.offset).split(/\r\n|\n|\r/);
                result.push(...lines.slice(Math.max(first-page.line,0),Math.min(last-page.line+1,page.count)));
            }
            return result;
        } finally {
            if (owner.sourceToken) void rpc('structureClose',{source:owner.sourceToken}).catch(()=>{});
        }
    };
}

/** Parse only terminated physical lines. Keep a resumable checkpoint from
 * before the provisional EOF flush, including pending YAML and multi records. */
export async function readLammpsLog({rpc,server,path,signal,previous,progress,force=false,savedStamp}) {
    const request={server,path,lammpsLive:true};
    const snapshot=await rpc('structureStat',request,signal);
    const owner={sourceToken:snapshot.source};
    try {
        signal.throwIfAborted();
        const {size,mtime}=snapshot;
        if (!Number.isSafeInteger(size) || size<0) throw new RangeError('无效的结构文件读取区间');
        const read=makeRemoteRangeReader(rpc,request,snapshot,owner,signal,{allowGrowth:true});
        const verified=await compareSnapshot(previous,snapshot,read);
        if (!force && verified==='cached') {
            const matchesSaved=await matchesStamp(savedStamp,previous.stamp,read);
            signal.throwIfAborted();
            progress?.(size,size);
            return {...previous,mode:'cached',matchesSaved};
        }
        let mode=force && verified!=='replace' ? 'reread' : verified;
        const append=mode==='append';
        const start=append ? previous.completeBytes : 0;
        const parser=append ? previous.parser.fork() : createThermoParser(path.split('/').at(-1),true);
        const pages=append ? previous.pages.slice() : [];
        let line=append ? previous.line : 1, previousCR=append && previous.previousCR;
        let completeBytes=start,remainder=new Uint8Array(0);
        let text=size<=chunkSize ? append ? previous.text.slice(0,previous.completeChars) : '' : undefined;
        let yielded=performance.now();
        progress?.(start,size);
        for (let pos=start;pos<size;) {
            const block=new Uint8Array(await read(pos,Math.min(chunkSize,size-pos)));
            signal.throwIfAborted();
            if (block.includes(0)) throw new Error('请选择文本 LAMMPS 日志。');
            pos+=block.length;
            let bytes=join(remainder,block);
            // A CR ending an earlier chunk or snapshot may be followed by LF.
            if (previousCR && bytes[0]===10) {
                completeBytes++;
                if (text!==undefined) text+='\n';
                bytes=bytes.subarray(1);
            }
            previousCR=false;
            const boundary=Math.max(bytes.lastIndexOf(10),bytes.lastIndexOf(13))+1;
            const firstBreak=remainder.length+block.length>maxLine ? bytes.findIndex(b=>b===10 || b===13) : -1;
            if (bytes.length-boundary>maxLine || firstBreak>maxLine) throw new RangeError('LAMMPS 日志单行过长，请检查文件格式。');
            remainder=bytes.slice(boundary);
            if (boundary) {
                const part=bytes.subarray(0,boundary);
                previousCR=part.at(-1)===13;
                const content=decode(part,completeBytes);
                if (text!==undefined) text+=content;
                const rows=content.split(/\r\n|\n|\r/);
                rows.pop();
                pages.push({offset:completeBytes,length:boundary,line,count:rows.length,hash:await hash(part)});
                for (let i=0;i<rows.length;i+=2048) {
                    if (performance.now()-yielded>=12) {
                        await yieldTask();
                        signal.throwIfAborted();
                        yielded=performance.now();
                    }
                    parser.write(rows.slice(i,i+2048));
                }
                completeBytes+=boundary;line+=rows.length;
            }
            progress?.(pos,size);
        }
        const completeChars=text?.length;
        if (text!==undefined) text+=decode(remainder,completeBytes);
        const report=parser.fork().end(remainder.length>0);
        const anchors=await collectAnchorHashes(read,size);
        const stamp=await stampFor(size,anchors);
        const matchesSaved=await matchesStamp(savedStamp,stamp,read);
        // Rewriting identical bytes may only have changed the modification time.
        if (mode==='replace' && previous?.size===size && previous.stamp?.digest===stamp.digest) mode='reread';
        signal.throwIfAborted();
        return {text,completeBytes,completeChars,size,mtime,anchors,signature:await caseSignature(anchors),stamp,matchesSaved,mode,report,line,previousCR,parser,pages,
            scannedBytes:size-start,readSource:sourceReader(rpc,request,pages)};
    } finally {
        if (owner.sourceToken) void rpc('structureClose',{source:owner.sourceToken}).catch(()=>{});
    }
}
