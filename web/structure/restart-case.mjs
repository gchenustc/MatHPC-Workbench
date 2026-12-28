import {saveRestart,beginRestart,finishRestart} from './restart-lineage.mjs';
// The preview is not an authority to submit. Two independent decisions, tied
// to one backend-generated, fully verified VASP case and one Slurm receipt.
const previews=new WeakMap(),created=new WeakMap();
const stopped=new Set(['TIMEOUT','FAILED','CANCELLED','PREEMPTED','NODE_FAIL','OUT_OF_MEMORY']);
const hex=/^[a-f0-9]{64}$/;
const encoder=new TextEncoder();
const problem=code=>{throw Object.assign(Error(code),{restart:code});};
export function canRestartCase(api){
    return api.restartAllowed===true&&!api.local&&api.engine==='VASP'&&api.name==='OUTCAR'&&
        api.scheduler==='slurm'&&typeof api.job==='string'&&/^[1-9]\d{0,17}$/.test(api.job)&&stopped.has(api.state)&&
        typeof api.server==='string'&&!!api.server&&typeof api.folder==='string'&&api.folder.startsWith('/')&&
        api.folder.slice(1).split('/').every(n=>/^[a-zA-Z0-9_.@-]{1,240}$/.test(n)&&n!=='.'&&n!=='..')&&
        typeof api.active==='function'&&typeof api.rpc==='function';
}
const valid=(v,max)=>Number.isSafeInteger(v)&&v>0&&v<=max;
export function restartRequest(api,plan,tasks,minutes){
    if(!canRestartCase(api)||!api.active()||plan?.engine!=='VASP'||plan.problems?.length!==0||plan.manual?.length||
        plan.checkpoint!=='CONTCAR'||plan.source!=='INCAR'||plan.mode!=='relaxation'||!hex.test(plan.incarSha256)||
        !valid(plan.remaining,100000000)||!valid(tasks,256)||!valid(minutes,1440)||
        !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(plan.destination)||plan.path!==api.folder+'/'+plan.destination)return;
    return Object.freeze({server:api.server,job:api.job,state:api.state,folder:api.folder,destination:plan.destination,
        checkpoint:plan.checkpoint,remaining:plan.remaining,tasks,minutes,incarSha256:plan.incarSha256});
}
function current(api,req,signal){
    signal?.throwIfAborted();
    if(!canRestartCase(api)||!api.active()||['server','job','state','folder'].some(k=>api[k]!==req[k]))problem('changed');
}
const digest=async bytes=>new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
const asHex=bytes=>Array.from(bytes,n=>n.toString(16).padStart(2,'0')).join('');
async function check(response,req,entries){
    const expected='#!/bin/sh\n#SBATCH --nodes=1\n#SBATCH --ntasks='+req.tasks+'\n#SBATCH --time='+req.minutes+
        '\n#SBATCH --output=resume-%j.out\nset -eu\nsrun vasp_std\n';
    const {script,scriptHash,incar,proof,path,files}=response??{};
    if(path!==req.folder+'/'+req.destination||!hex.test(proof)||script!==expected||
        typeof incar!=='string'||!incar.length||incar.length>262144||!Array.isArray(files)||files.length>7)problem('changed');
    const nsw=incar.split('\n').map(s=>s.split(/[!#]/,1)[0].trim()).filter(s=>/^NSW\s*=/i.test(s));
    if(nsw.length!==1||!/^NSW\s*=\s*\d+$/i.test(nsw[0])||Number(nsw[0].split('=')[1])!==req.remaining)problem('changed');
    const checksum=await digest(encoder.encode(script));
    if(scriptHash!==btoa(String.fromCharCode(...checksum)).replace(/=+$/,''))problem('changed');
    const targets={CONTCAR:'POSCAR',INCAR:'INCAR',POTCAR:'POTCAR',KPOINTS:'KPOINTS',WAVECAR:'WAVECAR',CHGCAR:'CHGCAR',generated:'resume.slurm'};
    const seen=new Set(),review=[];
    for(const f of files){
        if(!f||!Object.hasOwn(targets,f.from)||f.to!==targets[f.from]||seen.has(f.from)||
            !valid(f.targetSize,16777216)||!hex.test(f.targetSha256))problem('changed');
        if(f.from!=='generated'){
            const entry=entries.find(v=>v.name===f.from);
            if(!entry||entry.dir||entry.link||entry.size!==f.size||!valid(f.size,16777216)||!hex.test(f.sha256))problem('changed');
        }
        if(f.from==='INCAR'||f.from==='generated'){
            const bytes=encoder.encode(f.from==='INCAR'?incar:script);
            if(f.targetSize!==bytes.length||f.targetSha256!==asHex(await digest(bytes)))problem('changed');
        }else if(f.targetSize!==f.size||f.targetSha256!==f.sha256)problem('changed');
        seen.add(f.from);review.push(Object.freeze({...f}));
    }
    if(['CONTCAR','INCAR','POTCAR','generated'].some(k=>!seen.has(k))||
        entries.some(e=>e.name==='KPOINTS')&&!seen.has('KPOINTS'))problem('changed');
    return Object.freeze({path,proof,incar,script,scriptHash,files:Object.freeze(review)});
}
export async function previewRestartCase(api,reviewRequest,entries,signal){
    if(!reviewRequest||!hex.test(reviewRequest.incarSha256))problem('changed');
    // Keep the local evidence hash out of RPC payloads and the job ledger.
    const {incarSha256,...request}=reviewRequest;
    current(api,request,signal);
    const result=await api.rpc('restartCase',{...request,op:'preview'},signal);
    const review=await check(result,request,entries);
    current(api,request,signal);
    if(review.files.find(f=>f.from==='INCAR').sha256!==incarSha256)problem('incar');
    previews.set(review,{api,request,entries});
    return review;
}
export async function createRestartCase(review,confirmed,signal){
    const p=previews.get(review);
    if(!p||confirmed!==true)problem('confirm');
    const {api,request,entries}=p;
    current(api,request,signal);previews.delete(review);
    try{
        const result=await api.rpc('restartCase',{...request,op:'create',proof:review.proof,confirmed:true,__authRetry:true});
        const snapshot=await check(result,request,entries);
        if(JSON.stringify(snapshot)!==JSON.stringify(review)||!/^[a-f0-9-]{36}$/.test(result.receipt))problem('changed');
        const record=saveRestart(api.storage,request,snapshot);
        current(api,request,signal);
        created.set(snapshot,{...p,record,receipt:result.receipt});
        return snapshot;
    }catch{problem('inspect');}
}
export async function submitRestartCase(snapshot,confirmed,signal){
    const p=created.get(snapshot);
    if(!p||confirmed!==true)problem('confirm');
    const {api,request,receipt}=p;
    current(api,request,signal);
    created.delete(snapshot);
    // Persist the uncertain state first. A disconnect, rejected confirmation,
    // ambiguous response or renderer shutdown never repeats this request.
    let pending;
    try{pending=beginRestart(api.storage,p.record);}catch{problem('used');}
    try{
        const response=await api.rpc('submitJob',{server:request.server,scheduler:'slurm',flow:true,directory:snapshot.path,
            path:snapshot.path+'/resume.slurm',hash:snapshot.scriptHash,__authRetry:true,
            restart:{...request,proof:snapshot.proof,confirmed:true,receipt}});
        const found=/^Submitted batch job ([1-9]\d{0,17})$/.exec(String(response?.text||'').trim());
        if(!found)problem('unknown');
        finishRestart(api.storage,pending,found[1]);
        return found[1];
    }catch{problem('unknown');}
}
