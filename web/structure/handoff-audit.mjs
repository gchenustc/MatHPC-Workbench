// Offline verifier for the two handoff writers, not a general ZIP reader.
// No decompressor, file paths, extraction, dynamic execution or network API.
import {zipCrc32} from './batch.mjs';

const MiB=1024*1024;
export const handoffLimits=Object.freeze({bytes:64*MiB,entries:128,name:240,manifest:MiB,sums:16*1024});
const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const manifestName='manifest.json',artifactName='handoff.json',sumsName='SHA256SUMS';
function fail(code='archive'){throw Object.assign(new Error('Handoff ZIP: '+code),{code});}
function decode(bytes,code){
    try{return decoder.decode(bytes);}catch{fail(code);}
}
function pathKey(name){
    if(typeof name!=='string'||!name||name.length>handoffLimits.name)fail('path');
    const parts=name.split('/');
    if(parts.some(part=>!/^[-_A-Za-z0-9\u4e00-\u9fff][._A-Za-z0-9\u4e00-\u9fff-]*$/.test(part)||
        part.endsWith('.')||/^(?:con|aux|prn|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part)))fail('path');
    return name.toLowerCase();
}

// Match local and central entries in order and account for every byte. Limit
// to the simple ZIP32 layout used by batchArchive. Never trust declared sizes
// to allocate output buffers. The combined payload fits in the input itself.
function unpack(bytes){
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const u16=i=>view.getUint16(i,true),u32=i=>view.getUint32(i,true);
    const end=bytes.length-22;
    if(end<0||u32(end)!==0x06054b50||u32(end+4)||u16(end+20))fail();
    const count=u16(end+10),offset=u32(end+16);
    if(count>handoffLimits.entries)fail('limit');
    if(!count||u16(end+8)!==count||offset+u32(end+12)!==end)fail();
    const files=new Map(),seen=new Set(),parents=new Set();
    let local=0,idx=offset;
    for(let i=0;i<count;i++){
        if(idx+46>end||local+30>offset||u32(idx)!==0x02014b50||u32(local)!==0x04034b50||
            u32(idx+42)!==local||u16(idx+30)||u16(idx+32)||u16(idx+34)||u16(local+28))fail();
        const flags=u16(idx+8),attr=u32(idx+38),type=(attr>>>16)&0xf000;
        if((flags!==0x800&&flags!==0)||u16(idx+10)||![10,20].includes(u16(idx+6))||
            (attr&0x418)||(type&&type!==0x8000))fail('unsupported');
        // version, flags, method, time, date, CRC, both sizes and filename length
        for(let j=0;j<24;j++)if(bytes[idx+6+j]!==bytes[local+4+j])fail();
        const size=u32(idx+20),width=u16(idx+28),start=local+30+width;
        if(!width||width>handoffLimits.name||size!==u32(idx+24)||idx+46+width>end||start+size>offset)fail();
        const raw=bytes.subarray(local+30,start);
        if(raw.some((n,k)=>n!==bytes[idx+46+k]||(!flags&&n>=128)))fail();
        const name=decode(raw,'path'),key=pathKey(name);
        if(seen.has(key)||parents.has(key))fail('duplicate');
        for(let p=key.indexOf('/');p>=0;p=key.indexOf('/',p+1)){
            const parent=key.slice(0,p);
            if(seen.has(parent))fail('duplicate');
            parents.add(parent);
        }
        seen.add(key);
        if(((name===manifestName||name===artifactName)&&size>handoffLimits.manifest)||
            (name===sumsName&&size>handoffLimits.sums))fail('limit');
        files.set(name,{data:bytes.subarray(start,start+size),crc:u32(idx+16)});
        local=start+size;idx+=46+width;
    }
    if(local!==offset||idx!==end)fail();
    return files;
}

function controlText(file){
    if(!file.crcOk)fail('crc');
    return decode(file.data,'manifest');
}
function readManifest(file){
    const text=controlText(file);
    // JSON.parse silently accepts duplicate property names. Before parsing,
    // bound nesting and track decoded keys per object, including escaped keys.
    const stack=[];
    for(let i=0;i<text.length;i++){
        const c=text[i];
        if(c==='{'||c==='['){
            if(stack.length>=24)fail('limit');
            stack.push(c==='{' ? new Set() : null);
        }else if(c==='}'||c===']')stack.pop();
        else if(c==='"'){
            const at=i;
            while(++i<text.length&&text[i]!=='"')if(text[i]==='\\')i++;
            if(i>=text.length)fail('manifest');
            let j=i+1;
            while(j<text.length&&/\s/.test(text[j]))j++;
            if(text[j]!==':')continue;
            const keys=stack.at(-1);
            let key;
            try{key=JSON.parse(text.slice(at,i+1));}catch{fail('manifest');}
            if(!keys||keys.has(key))fail('duplicate');
            keys.add(key);
        }
    }
    try{return JSON.parse(text);}catch{fail('manifest');}
}
function digest(value){
    if(value===undefined)return;
    if(typeof value!=='string'||!/^[\da-f]{64}$/i.test(value))fail('manifest');
    return value.toLowerCase();
}
function size(value){
    if(value!==undefined&&(!Number.isSafeInteger(value)||value<0||value>handoffLimits.bytes))fail('manifest');
    return value;
}
function artifactPlan(m){
    const isStatic=m.mapping==='relax-static';
    if(m.schema!=='mathpc-vasp-handoff/1'||(!isStatic&&m.mapping!=='scf-dos'))fail('schema');
    pathKey(m.targetPath);
    const parts=m.targetPath.split('/');
    if(parts.length!==2||!/^[A-Za-z0-9_\u4e00-\u9fff][A-Za-z0-9_\u4e00-\u9fff-]{0,47}$/.test(parts[0])||
        parts[1]!== (isStatic?'POSCAR':'CHGCAR'))fail('path');
    if(m.source!==undefined&&m.source?.name!==(isStatic?'CONTCAR':'CHGCAR'))fail('manifest');
    if(m.reference!==undefined){
        if(m.reference?.name!=='POSCAR')fail('manifest');
        digest(m.reference.sha256);size(m.reference.size);
    }
    if(!size(m.size))fail('manifest');
    return [{name:m.targetPath,bytes:m.size,hash:digest(m.sha256),
        sourceHash:digest(m.source?.sha256),sourceSize:size(m.source?.size)}];
}
function researchPlan(m){
    if(m.schema!=='mathpc.handoff.v1')fail('schema');
    if(m.tables!==undefined&&!Array.isArray(m.tables))fail('manifest');
    const allowed=['report.txt','results.tsv'];
    if(m.files===undefined)return allowed.slice(0,m.tables?2:1).map(name=>({name}));
    if(!Array.isArray(m.files)||!m.files.length||m.files.length>2)fail('manifest');
    const seen=new Set();
    const plan=m.files.map(item=>{
        const name=typeof item==='string'?item:item?.name;
        pathKey(name);
        if(!allowed.includes(name))fail('manifest');
        if(seen.has(name))fail('duplicate');
        seen.add(name);
        const hash=digest(item.sha256),bytes=size(item.bytes);
        if(hash&&!bytes)fail('manifest');
        return {name,hash,bytes};
    });
    if(!seen.has('report.txt')||(m.tables&&!seen.has('results.tsv')))fail('manifest');
    return plan;
}
function readSums(file,plan){
    const allowed=new Set([...plan.map(item=>item.name),manifestName]);
    const sums=new Map(),lines=controlText(file).split(/\r?\n/);
    if(!lines.at(-1))lines.pop();
    for(const line of lines){
        const match=/^([\da-f]{64})  ([^\r\n]+)$/i.exec(line);
        if(!match)fail('manifest');
        const [,hash,name]=match;
        pathKey(name);
        if(!allowed.has(name)||sums.has(name))fail('manifest');
        sums.set(name,hash.toLowerCase());
    }
    if(sums.size!==allowed.size)fail('manifest');
    return sums;
}
async function sha256(bytes,signal){
    signal?.throwIfAborted();
    let value;
    try{value=await globalThis.crypto.subtle.digest('SHA-256',bytes);}
    catch{fail('crypto');}
    signal?.throwIfAborted();
    return Array.from(new Uint8Array(value),b=>b.toString(16).padStart(2,'0')).join('');
}

export async function auditHandoffZip(file,{signal}={}){
    signal?.throwIfAborted();
    if(!file||!Number.isSafeInteger(file.size)||file.size<22||file.size>handoffLimits.bytes||
        typeof file.arrayBuffer!=='function')fail('limit');
    let buffer;
    try{buffer=await file.arrayBuffer();}catch{fail('read');}
    signal?.throwIfAborted();
    if(!(buffer instanceof ArrayBuffer)||buffer.byteLength!==file.size||buffer.byteLength>handoffLimits.bytes)fail('read');
    const files=unpack(new Uint8Array(buffer));
    const artifact=files.has(artifactName);
    if(artifact===files.has(manifestName))fail('schema');
    for(const entry of files.values())entry.crcOk=zipCrc32(entry.data)===entry.crc;
    const index=artifact?artifactName:manifestName;
    const manifest=readManifest(files.get(index));
    if(!manifest||typeof manifest!=='object')fail('manifest');
    const plan=artifact?artifactPlan(manifest):researchPlan(manifest);
    const entries=[],counts={verified:0,missing:0,extra:0,changed:0,unverified:0};
    const record=(name,status,reason,detail={})=>{
        counts[status]++;
        entries.push({name,status,reason,...detail});
    };
    // Normal rows represent payloads. Surface metadata as exception rows only:
    // in particular a manifest cannot authenticate itself or its publisher.
    const expected=new Set([index,...plan.map(item=>item.name)]);
    let sums;
    if(!artifact){
        expected.add(sumsName);
        if(files.has(sumsName)){
            sums=readSums(files.get(sumsName),plan);
            const actual=await sha256(files.get(index).data,signal);
            if(actual!==sums.get(index))record(index,'changed','sha256',{sha256:actual,sumsHash:sums.get(index)});
        }else if(plan.some(item=>item.hash))record(sumsName,'missing','absent');
    }
    for(const item of plan){
        const {name,bytes,hash,sourceHash,sourceSize}=item,file=files.get(name);
        if(!file){record(name,'missing','absent');continue;}
        const actual=await sha256(file.data,signal);
        const sumsHash=sums?.get(name);
        const detail={bytes:file.data.length,sha256:actual,expectedBytes:bytes,expectedHash:hash};
        if(sourceHash&&sourceHash!==hash)detail.sourceHash=sourceHash;
        if(sourceSize!==undefined&&sourceSize!==bytes)detail.sourceBytes=sourceSize;
        if(sumsHash&&sumsHash!==hash)detail.sumsHash=sumsHash;
        const mismatch=[hash,sourceHash,sumsHash].some(h=>h!==undefined&&h!==actual);
        if(!file.crcOk)record(name,'changed','crc',detail);
        else if([bytes,sourceSize].some(b=>b!==undefined&&b!==file.data.length))record(name,'changed','size',detail);
        else if(mismatch)record(name,'changed','sha256',detail);
        else if(!hash)record(name,'unverified','legacy',detail);
        else record(name,'verified','match',detail);
    }
    for(const [name,file] of files)if(!expected.has(name))
        record(name,'extra',file.crcOk?'unexpected':'crc',{bytes:file.data.length});
    signal?.throwIfAborted();
    const status=counts.changed||counts.missing||counts.extra?'issues':counts.unverified?'unverified':'verified';
    return {kind:artifact?'artifact':'research',status,entries,counts};
}
