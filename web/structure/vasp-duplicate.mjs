// Transient evidence for the explicit submission review only. Never use
// normalized sweep groups, paths, timestamps or job IDs as input identities.
import {digest} from './campaign.mjs';
import {caseName} from './case-ledger.mjs';
import {makeRemoteRangeReader} from './input-reader.mjs';

const core=['INCAR','POSCAR','KPOINTS','POTCAR'];
const companions=['WAVECAR','CHGCAR','TMPCAR','TAUCAR','WAVEDER','KPOINTS_OPT','KPOINTS_ELPH','ICONST','vdw_kernel.bindat','vaspwave.h5'];
const hashOK=s=>typeof s==='string' && /^[0-9a-f]{64}$/.test(s);
const safeName=name=>caseName(name) && !/[*?\[\]\u202a-\u202e\u2066-\u2069]/.test(name);
const validPath=s=>typeof s==='string' && s.startsWith('/') && s.length<=3500 && s.slice(1).split('/').every(safeName);
const MiB=1024*1024;

// Use declarations only to decide which extra files are required. The full
// unchanged INCAR bytes, including ENCUT, comments and line endings, count.
function required(text,files){
    if(!text?.trim() || text.includes('\0'))return;
    const headers=new Map();
    for(const line of text.replace(/[!#].*$/gm,'').split(/[;\r\n]/)){
        const key=/^\s*(ISTART|ICHARG|IMAGES|KPOINTS_OPT_MODE)\b/i.exec(line)?.[1].toUpperCase();
        if(!key)continue;
        const raw=/^\s*\w+\s*=\s*\+?(\d+)\s*$/.exec(line);
        if(!raw || headers.has(key))return;
        headers.set(key,Number(raw[1]));
    }
    const start=headers.get('ISTART')??0,charge=headers.get('ICHARG')??2;
    if(start>3 || ![0,1,2,10,11,12].includes(charge) || headers.get('IMAGES'))return;
    const needs=[];
    if(start>0)needs.push('WAVECAR');
    if(start===3)needs.push('TMPCAR');
    if(charge===1 || charge===11)needs.push('CHGCAR');
    if(headers.has('KPOINTS_OPT_MODE') && !files.has('KPOINTS_ELPH'))needs.push('KPOINTS_OPT');
    return needs;
}

async function read(api,entry,signal){
    const {server,folder,join,rpc}=api,{name,size,modified}=entry;
    const scope={server,path:join(folder,name),noRecent:true};
    const text=name==='INCAR';
    if(size>(text?MiB:8192*MiB))return;
    const stat=await rpc('structureStat',scope,signal),owner={sourceToken:stat?.source};
    try{
        if(!owner.sourceToken || size!==stat.size || modified>0 && stat.mtime*1000!==modified)return;
        const reader=makeRemoteRangeReader(rpc,scope,stat,owner,signal);
        if(!text){
            const h=await reader.prefixDigest(size);
            if(h.byteLength===32)return {hash:Array.from(new Uint8Array(h),v=>v.toString(16).padStart(2,'0')).join('')};
        }
        // SFTP-only servers can still supply bounded, exact raw bytes.
        if(size>12*MiB)return;
        const bytes=new Uint8Array(size);
        for(let off=0;off<size;off+=MiB)bytes.set(new Uint8Array(await reader(off,Math.min(MiB,size-off))),off);
        return {hash:await digest(bytes),text:text?new TextDecoder('utf-8',{fatal:true}).decode(bytes):undefined};
    }finally{
        if(owner.sourceToken)await rpc('structureClose',{source:owner.sourceToken}).catch(()=>{});
    }
}

// known contains only the exact digests already validated in *this* review.
// No reads of sibling folders, outputs, scripts or local history.
export async function vaspIdentity(api,signal,{files,known=[],incar,extras=[],products=[]}={}){
    const {server,folder}=api;
    let file='';
    const unknown=reason=>({server,folder,reason,file});
    signal.throwIfAborted();
    if(api.local || !server || !api.active() || !validPath(folder))return unknown('folder');
    if(extras.length>24 || !extras.every(safeName))return unknown('names');
    try{
        if(!files){
            const listing=await api.rpc('list',{server,path:folder,nocache:true,noRecent:true},signal);
            if(listing?.path!==folder || listing.file || listing.truncated || !Array.isArray(listing.entries))return unknown('folder');
            files=new Map(listing.entries.map(f=>[f.name,f]));
            if(files.size!==listing.entries.length)return unknown('folder');
        }
        const checked=new Map(known);
        const names=new Set([...core,...extras,...checked.keys(),...companions.filter(n=>files.has(n))]);
        if(![...names].every(safeName))return unknown('names');
        const parts=[];
        for(file of names){
            signal.throwIfAborted();
            if(!api.active() || server!==api.server)return unknown('folder');
            const entry=files.get(file);
            if(!entry)return unknown('missing');
            if(entry.name!==file || entry.link || entry.dir || !Number.isSafeInteger(entry.size) || entry.size<=0)return unknown('file');
            const prior=checked.get(file);
            if(prior && (!hashOK(prior.hash) || prior.size!==entry.size))return unknown('file');
            const proof=prior && (file!=='INCAR' || incar!=null)?prior:await read(api,entry,signal);
            if(!hashOK(proof?.hash) || prior && prior.hash!==proof.hash)return unknown('file');
            parts.push([file,entry.size,proof.hash]);
            if(file==='INCAR'){
                const requiredFiles=required(proof.text??incar,files);
                if(!requiredFiles)return unknown('settings');
                requiredFiles.forEach(name=>names.add(name));
            }
        }
        file='';
        // Preserve declared upstream product names/bytes, not the scheduler IDs.
        if(products.some(([name,hash])=>!safeName(name) || !hashOK(hash)))return unknown('dependency');
        parts.sort(([a],[b])=>a<b?-1:a>b?1:0);
        const identity=await digest(JSON.stringify([parts,products.map(p=>JSON.stringify(p)).sort()]));
        if(!api.active() || server!==api.server)return unknown('folder');
        return {server,folder,identity,names:parts.map(p=>p[0]),products:products.map(p=>p[0]).sort()};
    }catch{return unknown(file?'file':'folder');}
    finally{signal.throwIfAborted();}
}

export function duplicateGroups(items){
    const seen=new Set(),buckets=new Map(),unverified=[];
    for(const item of items){
        const dir=JSON.stringify([item.server,item.folder]);
        if(seen.has(dir))continue;
        seen.add(dir);
        if(!item.server || !hashOK(item.identity)){unverified.push(item);continue;}
        const key=JSON.stringify([item.server,item.identity]);
        if(!buckets.has(key))buckets.set(key,[]);
        buckets.get(key).push(item);
    }
    const groups=[...buckets.values()];
    return {duplicates:groups.filter(g=>g.length>1),single:groups.filter(g=>g.length===1).flat(),unverified};
}
