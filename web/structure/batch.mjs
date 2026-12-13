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
