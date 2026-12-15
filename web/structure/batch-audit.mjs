// Evidence for a single successful local frame export. Never read a target by
// absolute path here: the desktop process authorizes one OS-picked directory.
import {batchStem} from './batch.mjs';

const extensions=new Map([['poscar','.vasp'],['pdb','.pdb'],['cif','.cif'],['lammps-data','.data'],['xyz','.xyz'],['extxyz','.extxyz']]);
const maxBytes=64*1024*1024;
const approvedName=(plan,entry)=>Number.isSafeInteger(entry.index) && entry.index>=0 &&
    entry.name===plan.stem+'-'+(entry.index+1)+extensions.get(plan.format);
const evidence=(row,plan,entry)=>row?.status==='written' && row.job===plan.id && row.name===entry.name &&
    row.frame===entry.index+1 && row.format===plan.format && (row.step===null || typeof row.step==='string') &&
    Number.isSafeInteger(row.bytes) && row.bytes>0 && row.bytes<=maxBytes && typeof row.sha256==='string' && /^[a-f0-9]{64}$/.test(row.sha256);
export const auditSourceError='批次来源已变化或无法核验，请重新打开原轨迹。';
const reviewAgain='批次记录已变化，请重新验收。';
export const auditFolderError='请选择原批量导出目录，未处理任何文件。';
export const outputChanged='重生成的内容与原导出记录不符，未补写该文件。';

// A receipt proves the bytes of one completed output, not the remaining input.
// A resumable plan also needs a full digest from a fresh, non-growing handle.
const changed='轨迹源文件或解析设置已变化，请重新打开后开始新批次。';
const unavailable='无法核验轨迹内容，未续跑。请重试或重新打开后开始新批次。';
const unverified='批次没有完整的源文件校验记录，不能续跑。可创建新批次。';
const oversized='轨迹超过 64 MiB，可新建批次，但不支持续跑。';
const validHash=hash=>typeof hash==='string' && /^[a-f0-9]{64}$/.test(hash);
const sourceBytes=plan=>Number(plan.fingerprint?.split(':')[0]);

// The parser can retain the first frame even when later frames are read on
// demand. Remember only evidence it already received, never a sample or an
// extra copy of the trajectory. No new network request when opening a file.
const hex=buffer=>Array.from(new Uint8Array(buffer),b=>b.toString(16).padStart(2,'0')).join('');
export async function openedBatchDigest(data,size) {
    if (!size || size>maxBytes) return null;
    const bytes=typeof data==='string' ? new TextEncoder().encode(data) : data;
    if (bytes?.byteLength!==size) return null;
    return hex(await globalThis.crypto.subtle.digest('SHA-256',bytes));
}
export function observeBatchReads(reader,size) {
    if (size>maxBytes) return reader;
    const read=async(offset,length,options)=>{
        const bytes=await reader(offset,length,options);
        if (offset===0 && length===size) read.openedDigest??=openedBatchDigest(bytes,size).catch(()=>null);
        return bytes;
    };
    read.prefixDigest=async length=>{
        const digest=await reader.prefixDigest(length);
        if (length===size && digest.byteLength===32) read.openedDigest??=hex(digest);
        return digest;
    };
    return read;
}

export async function readBatchDigest(rpc,payload,fingerprint,release,signal) {
    signal.throwIfAborted();
    const fresh=await rpc('structureStat',payload,signal);
    try {
        signal.throwIfAborted();
        const {size,mtime,source}=fresh;
        if (!Number.isSafeInteger(size) || !Number.isSafeInteger(mtime) || [size,mtime].join(':')!==fingerprint)
            throw Error(changed);
        if (size<1 || size>maxBytes || !source) return null;
        // Never fall back to transferring the trajectory if a host cannot hash.
        const result=await rpc('structureDigest',{...payload,source,size,mtime,length:size,allowGrowth:false},signal).catch(()=>null);
        signal.throwIfAborted();
        return validHash(result?.hash) ? result.hash : null;
    } finally {release(fresh.source);}
}

export function batchResumeIssue(plan,source) {
    if (sourceBytes(plan)>maxBytes) return oversized;
    if (!plan.fingerprint || !validHash(plan.sourceSha256) || !plan.sourceFormat) return unverified;
    if (!source.readBatchDigest) return unavailable;
    if (plan.fingerprint!==source.fingerprint || plan.sourceFormat!==source.format || plan.dumpMappingKey!==source.dumpMappingKey)
        return changed;
    return '';
}

export async function captureBatchSource(plan,source,signal) {
    plan.sourceFormat=source.format;
    if (!plan.fingerprint || sourceBytes(plan)>maxBytes || !source.readBatchDigest) return;
    const opened=await source.openedBatchDigest();
    signal.throwIfAborted();
    if (!validHash(opened)) return;
    plan.sourceSha256=await source.readBatchDigest(plan.fingerprint,signal);
    signal.throwIfAborted();
    if (plan.fingerprint!==source.fingerprint || plan.sourceSha256 && plan.sourceSha256!==opened) throw Error(changed);
}

export async function verifyBatchSource(plan,source,signal) {
    const issue=batchResumeIssue(plan,source);
    if (issue) throw Error(issue);
    const opened=await source.openedBatchDigest();
    signal.throwIfAborted();
    if (!validHash(opened)) throw Error(unavailable);
    if (opened!==plan.sourceSha256) throw Error(changed);
    let hash;
    try {hash=await source.readBatchDigest(plan.fingerprint,signal);}
    catch (error) {
        signal.throwIfAborted();
        throw Error(error.message===changed ? changed : unavailable);
    }
    signal.throwIfAborted();
    if (!validHash(hash)) throw Error(unavailable);
    if (hash!==plan.sourceSha256 || batchResumeIssue(plan,source)) throw Error(changed);
}

export function sameBatchDirectory(plan,dir) {
    const normalized=p=>p.replace(/\\/g,'/').toLowerCase();
    return Boolean(plan.directory && dir?.directory && normalized(plan.directory)===normalized(dir.directory) &&
        (!plan.directoryId || dir.directoryId===plan.directoryId));
}

export async function frameReceipt(entry,format,{step,text}) {
    const content=new TextEncoder().encode(text);
    if (!content.length || content.length>maxBytes) throw Error('批次超过 64 MiB，请缩小帧范围。');
    const digest=await globalThis.crypto.subtle.digest('SHA-256',content);
    return {frame:entry.index+1,step:step==null ? null : String(step),format,bytes:content.length,
        sha256:Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')};
}

export function sameReceipt(a,b) {
    return !!a && !!b && ['frame','step','format','bytes','sha256'].every(k=>a[k]===b[k]);
}

function recordsByName(snapshot) {
    const plan=snapshot?.plan;
    if (!plan?.id || plan.destination!=='local' || !plan.directory || !extensions.has(plan.format) ||
        !Array.isArray(plan.entries) || !plan.entries.length || batchStem(plan.stem)!==plan.stem ||
        plan.entries.some(entry=>!approvedName(plan,entry)) ||
        new Set(plan.entries.map(entry=>entry.name)).size!==plan.entries.length) throw Error(reviewAgain);
    const records=new Map(snapshot.records.map(row=>[row.name,row]));
    return plan.entries.map(entry=>{
        const row=records.get(entry.name);
        return {entry,receipt:evidence(row,plan,entry)?row:null};
    });
}

export async function auditLocalBatch(native,snapshot,signal,onProgress) {
    const rows=recordsByName(snapshot);
    signal.throwIfAborted();
    const target=await native.beginStructureBatch(rows.map(r=>r.entry.name),{audit:true});
    if (target?.cancelled) return null;
    if (target?.error) throw Error(target.error);
    try {
        if (!sameBatchDirectory(snapshot.plan,target)) throw Error(auditFolderError);
        let done=0;
        for (const item of rows) {
            signal.throwIfAborted();
            const {entry:{name},receipt}=item;
            item.status='unverified';
            if (receipt) {
                const check=await native.auditStructureBatchFile({name,sha256:receipt.sha256,bytes:receipt.bytes});
                if (['verified','modified','missing'].includes(check?.status)) item.status=check.status;
            }
            done++;
            if (done===rows.length || done%16===0) onProgress?.(done,rows.length);
        }
        signal.throwIfAborted();
        return {plan:snapshot.plan,rows,missing:rows.filter(item=>item.status==='missing')};
    } finally {await native.endStructureBatch();}
}

// On replay, never trust a stale audit button, a previous "written" status
// without a matching hash, or current export settings in place of saved ones.
export async function checkBatchSource(plan,source) {
    if (!plan.fingerprint || source.fingerprint!==plan.fingerprint || plan.dumpMappingKey!==source.dumpMappingKey ||
        typeof source.readBatchFingerprint!=='function' || await source.readBatchFingerprint()!==plan.fingerprint)
        throw Error(auditSourceError);
}

export function assertRepairJournal(audit,snapshot) {
    if (!audit?.missing?.length || snapshot?.plan?.id!==audit.plan.id ||
        JSON.stringify(snapshot.plan)!==JSON.stringify(audit.plan)) throw Error(reviewAgain);
    const current=new Map(recordsByName(snapshot).map(({entry,receipt})=>[entry.name,receipt]));
    for (const {entry,receipt} of audit.missing) {
        if (!sameReceipt(current.get(entry.name),receipt)) throw Error(reviewAgain);
    }
}

export const auditLabels={
    verified:['一致','Verified'],missing:['缺失','Missing'],modified:['已改动','Modified'],unverified:['未核验','Unverified']
};

export function auditReport(audit,english) {
    const lang=english?1:0, counts={verified:0,missing:0,modified:0,unverified:0};
    const rows=audit.rows.map(({entry,status,receipt})=>{
        counts[status]++;
        return [auditLabels[status][lang],entry.name,entry.index+1,receipt?.step ?? '–',audit.plan.format,
            receipt?.bytes ?? '–',receipt?.sha256 ?? '–'].join('\t');
    });
    return [Object.entries(counts).map(([status,n])=>auditLabels[status][lang]+' '+n).join(' · '),
        audit.plan.directory,english ? 'Status\tFile\tFrame\tSource step\tFormat\tBytes\tSHA-256' : '状态\t文件\t帧号\t原始步号\t格式\t字节数\tSHA-256',
        ...rows].join('\n');
}
