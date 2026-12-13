import {fail} from './spectra-core.mjs';

const MiB=1024*1024;
export async function* textChunks(bytes,{limit=80*MiB,progress}={}){
    if(!bytes?.length)fail('text');
    const gzip=bytes[0]===0x1f && bytes[1]===0x8b;
    if(!gzip && bytes.byteLength>limit)fail('size');
    const decoder=new TextDecoder('utf-8',{fatal:true});
    let offset=0,total=0;
    const stream=new ReadableStream({
        pull(target){
            if(offset>=bytes.byteLength){target.close();return;}
            const end=Math.min(offset+256*1024,bytes.byteLength);
            target.enqueue(bytes.subarray(offset,end));offset=end;
        }
    });
    if(gzip && typeof DecompressionStream!=='function')fail('gzip');
    const reader=(gzip?stream.pipeThrough(new DecompressionStream('gzip')):stream).getReader();
    try{
        for(;;){
            const {value,done}=await reader.read();
            if(done)break;
            total+=value.byteLength;
            if(total>limit)fail('size');
            const text=decoder.decode(value,{stream:true});
            if(text.includes('\0'))fail('text');
            if(text)yield text;
            progress?.(total,offset/bytes.length);
        }
        const tail=decoder.decode();
        if(tail)yield tail;
    }catch(e){
        if(e.problem)throw e;
        fail(gzip?'gzip':'text');
    }finally{
        await reader.cancel().catch(()=>{});
    }
}
export async function decodeText(bytes,limit){
    const chunks=[];
    for await(const piece of textChunks(bytes,{limit}))chunks.push(piece);
    return chunks.join('');
}
// Coalesce decompressor chunks; 16 KiB gzip chunks are much shorter than
// a single orbital-resolved COHPCAR record. Keep at most one unfinished row.
export async function* textLines(bytes,{limit=768*MiB,maxLine=8*MiB,progress}={}){
    let line=0,left=[],length=0;
    for await(const piece of textChunks(bytes,{limit,progress})){
        let start=0,end;
        while((end=piece.indexOf('\n',start))>=0){
            if(end-start+length>maxLine)fail('line',line+1);
            const s=((length?left.join(''):'')+piece.slice(start,end)).trim();
            line++;
            if(s)yield {s,line};
            length=left.length=0;
            start=end+1;
        }
        if(start<piece.length){
            left.push(piece.slice(start));length+=piece.length-start;
            if(length>maxLine)fail('line',line+1);
        }
    }
    const s=left.join('').trim();
    if(s)yield {s,line:line+1};
}
