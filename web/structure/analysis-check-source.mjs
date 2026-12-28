import {makeRemoteRangeReader} from './input-reader.mjs';

// A check borrows only the selected path. Never subscribe to a growing parser,
// read siblings, or return a prefix that could look like a complete calculation.
export const checkTextLimit=24*1024*1024;
export async function readCheckText({rpc,server,path,signal,english=false}) {
    const tr=(zh,en)=>english?en:zh;
    signal.throwIfAborted();
    const location={server,path};
    const snapshot=await rpc('structureStat',location,signal);
    const owner={sourceToken:snapshot.source};
    try {
        signal.throwIfAborted();
        const size=snapshot.size;
        if(!Number.isSafeInteger(size)||size<1)throw Error(tr('当前输出为空或长度无效。','The current output is empty or has an invalid size.'));
        if(size>checkTextLimit)throw Error(tr('当前输出超过 24 MiB。请另选一份完整的较短计算记录。','Output exceeds 24 MiB. Select a shorter, complete run.'));
        const read=makeRemoteRangeReader(rpc,location,snapshot,owner,signal);
        const decoder=new TextDecoder('utf-8',{fatal:true}), parts=[];
        for(let pos=0;pos<size;){
            const bytes=await read(pos,Math.min(1024*1024,size-pos));
            signal.throwIfAborted();
            pos+=bytes.byteLength;
            let text;
            try {text=decoder.decode(bytes,{stream:pos<size});}
            catch {throw Error(tr('当前文件不是 UTF-8 文本。','This file is not UTF-8 text.'));}
            if(text.includes('\0'))throw Error(tr('不能核查二进制文件，请另选文本输出。','Choose a text output instead of a binary file.'));
            parts.push(text);
        }
        return parts.join('');
    } finally {
        if(owner.sourceToken)await Promise.resolve().then(()=>rpc('structureClose',{source:owner.sourceToken})).catch(()=>{});
    }
}
