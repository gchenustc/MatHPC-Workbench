export function batchStem(value) {
    const name = value.trim();
    if (!name || name.length > 60 || /^[. ]|[. ]$/.test(name) || /[\\/:*?"<>|\x00-\x1f]/.test(name) ||
        /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(name))
        throw new Error('请输入有效的文件名前缀，最多 60 个字符。');
    return name;
}

const crcTable=Uint32Array.from({length:256},(_,n)=>{
    for(let i=0;i<8;i++)n=(n>>>1) ^ (n&1 ? 0xedb88320 : 0);
    return n;
});
export function zipCrc32(data){
    let crc=0xffffffff;
    for(let i=0;i<data.length;i++)crc=(crc>>>8) ^ crcTable[(crc^data[i])&255];
    return (crc^0xffffffff)>>>0;
}

const archiveFail=(code='packageInvalid')=>{throw Error(code);};
const archiveDecoder=new TextDecoder('ascii',{fatal:true});
const archivePath=/^[A-Za-z0-9._ -]+(?:\/[A-Za-z0-9._ -]+)*$/;
const archiveDevice=/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;

// Read regular-file, uncompressed ZIPs used for local scientific data.
// This never extracts paths to disk; callers receive member byte views.
export function readStoredArchive(bytes,{limit=64*1024*1024,maxEntries=128,allowName=()=>true}={}){
    if(!(bytes instanceof Uint8Array))archiveFail();
    if(!Number.isSafeInteger(limit)||limit<22||!Number.isSafeInteger(maxEntries)||maxEntries<1||typeof allowName!=='function')archiveFail();
    if(bytes.byteLength>limit)archiveFail('packageSize');
    const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const u16=i=>v.getUint16(i,true),u32=i=>v.getUint32(i,true);
    const end=bytes.byteLength-22;
    if(end<0||u32(end)!==0x06054b50||u16(end+4)||u16(end+6)||u16(end+20)!==0)archiveFail();
    const count=u16(end+10),offset=u32(end+16),directorySize=u32(end+12);
    if(count>maxEntries)archiveFail('packageSize');
    if(u16(end+8)!==count||offset+directorySize!==end)archiveFail();
    const files=new Map(),seen=new Set();
    let local=0,index=offset;
    for(let i=0;i<count;i++){
        if(index+46>end||local+30>offset||u32(index)!==0x02014b50||u32(local)!==0x04034b50)archiveFail();
        const madeBy=u16(index+4),needed=u16(index+6),flags=u16(index+8),method=u16(index+10);
        const localNeeded=u16(local+4),localFlags=u16(local+6),localMethod=u16(local+8);
        const host=(madeBy>>>8)&255;
        if(![0,3].includes(host)||(madeBy&255)>63||needed>20||localNeeded!==needed||flags!==localFlags||flags&~0x800||method!==0||localMethod!==0||
            u16(index+12)!==u16(local+10)||u16(index+14)!==u16(local+12)||u32(index+16)!==u32(local+14)||
            u32(index+20)!==u32(index+24)||u32(index+20)!==u32(local+18)||u32(index+24)!==u32(local+22)||
            u32(index+42)!==local||u16(index+30)||u16(index+32)||u16(index+34)||u16(index+36)||u16(local+28))archiveFail();
        const nameLength=u16(index+28),size=u32(index+20),localNameLength=u16(local+26);
        if(!nameLength||nameLength>140||nameLength!==localNameLength||index+46+nameLength>end||local+30+nameLength+size>offset)archiveFail();
        const nameBytes=bytes.subarray(local+30,local+30+nameLength);
        if(nameBytes.some(n=>n>0x7f))archiveFail();
        const name=archiveDecoder.decode(nameBytes);
        if(!archivePath.test(name)||name.split('/').some(part=>part==='.'||part==='..'||/[. ]$/.test(part)||archiveDevice.test(part))||
            seen.has(name.toLowerCase())||archiveDecoder.decode(bytes.subarray(index+46,index+46+nameLength))!==name)archiveFail();
        try{if(allowName(name)!==true)archiveFail();}catch{archiveFail();}
        // DOS directory bit and Unix non-regular file types are never accepted.
        const external=u32(index+38),dosAttributes=external&0xffff,unixType=(external>>>16)&0xf000;
        if(name.endsWith('/')||(dosAttributes&0x10)||(host===3&&unixType!==0&&unixType!==0x8000)||host===0&&(external>>>16)!==0)archiveFail();
        const start=local+30+nameLength,data=bytes.subarray(start,start+size);
        if(zipCrc32(data)!==u32(local+14))archiveFail('packageDigest');
        files.set(name,data);seen.add(name.toLowerCase());
        local=start+size;index+=46+nameLength;
    }
    if(local!==offset||index!==end)archiveFail();
    return files;
}

export function batchArchive(files) {
    const encoder = new TextEncoder();
    const blocks = [], index = [];
    const header = size => new DataView(new ArrayBuffer(size));
    let offset = 0, indexed = 0;
    for (const file of files) {
        const name = encoder.encode(file.name), data = file.bytes instanceof Uint8Array ? file.bytes : encoder.encode(file.text);
        const crc=zipCrc32(data);
        const local = header(30);
        local.setUint32(0,0x04034b50,true); local.setUint16(4,20,true); local.setUint16(6,0x800,true);
        local.setUint16(12,33,true); local.setUint32(14,crc,true);
        local.setUint32(18,data.length,true); local.setUint32(22,data.length,true); local.setUint16(26,name.length,true);
        blocks.push(local.buffer,name,data);
        const record = header(46);
        record.setUint32(0,0x02014b50,true); record.setUint16(4,20,true); record.setUint16(6,20,true);
        record.setUint16(8,0x800,true); record.setUint16(14,33,true); record.setUint32(16,crc,true);
        record.setUint32(20,data.length,true); record.setUint32(24,data.length,true);
        record.setUint16(28,name.length,true); record.setUint32(42,offset,true);
        index.push(record.buffer,name);
        offset += 30+name.length+data.length; indexed += 46+name.length;
    }
    const end = header(22);
    end.setUint32(0,0x06054b50,true); end.setUint16(8,files.length,true); end.setUint16(10,files.length,true);
    end.setUint32(12,indexed,true); end.setUint32(16,offset,true);
    return new Blob([...blocks,...index,end.buffer],{type:'application/zip'});
}

export async function streamBatch(entries,{conflicts = [],read,write,signal,onConflicts,onProgress,onOutcome,pauseOnError}) {
    const written = [], skipped = [], failed = [];
    const names = new Set(conflicts);
    let processed = 0, paused = false;
    if (signal?.aborted || conflicts.length && !await onConflicts?.(conflicts))
        return {cancelled:true,written,skipped,failed,remaining:entries.length};
    for (const entry of entries) {
        if (signal?.aborted) break;
        const {name} = entry;
        let outcome;
        if (names.has(name)) { skipped.push(name); outcome = {name,status:'skipped'}; }
        else {
            try {
                const text = await read(entry);
                if (signal?.aborted) break;
                await write(name,text);
                written.push(name);
                outcome = {name,status:'written'};
            } catch (error) {
                if (signal?.aborted || error?.name === 'AbortError') break;
                const errorText = String(error?.message || error);
                failed.push({name,error:errorText});
                outcome = {name,status:'failed',error:errorText};
                paused = Boolean(pauseOnError?.(error));
            }
        }
        await onOutcome?.(outcome);
        processed++;
        onProgress?.(processed,entries.length,written.length);
        if (paused) break;
    }
    return {cancelled:!paused && processed < entries.length,paused,written,skipped,failed,remaining:entries.length-processed};
}
