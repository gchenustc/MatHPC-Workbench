import {digest,recognizeSubmission} from './campaign.mjs';
import {vaspIdentity} from './vasp-duplicate.mjs';
import {readEvidence,diagnoseText,jobEpoch} from './case-evidence.mjs';
import {recordCase} from './case-ledger.mjs';
import {makeRemoteRangeReader} from './input-reader.mjs';
import {calculationSource} from './calculation-source.mjs';
import {flowPath,flowNames,flowStates,flowError,flowJob,flowFingerprint,orderedPlan,reviewOutcome,storeFlow,loadFlow,savedFlowKey} from './flow-plan.mjs';

function bind(api,plan,node){
    if(api.local||!api.server||!api.active())flowError('target');
    return {...api,folder:flowPath(plan.root,node.dir)};
}
async function list(api,signal){
    const {path,file,truncated,entries}=await api.rpc('list',{server:api.server,path:api.folder,nocache:true,noRecent:true},signal);
    if(path!==api.folder||file||truncated||!Array.isArray(entries))flowError('folder',api.folder);
    const files=new Map(entries.map(e=>[e.name,e]));
    if(files.size!==entries.length)flowError('folder',api.folder);
    return files;
}
function regular(files,name,required){
    const e=files.get(name);
    if(!e){if(required)flowError('absent',name);return;}
    if(e.link||e.dir||!Number.isSafeInteger(e.size)||e.size<0||required&&e.size===0)flowError('regular',name);
    return e;
}
async function fingerprint(api,file,signal){
    if(!file)return null;
    const {rpc,server,folder,join}=api,{name,size,modified}=file;
    if(!size)return {size,modified,hash:''};
    const scope={server,path:join(folder,name),noRecent:true};
    const stat=await rpc('structureStat',scope,signal),owner={sourceToken:stat.source};
    try{
        if(stat.size!==size||modified>0&&stat.mtime*1000!==modified)flowError('changed',name);
        const read=makeRemoteRangeReader(rpc,scope,stat,owner,signal);
        let hash;
        if(size>1048576){
            const sha=await read.prefixDigest(size);
            if(sha.byteLength===32)hash=Array.from(new Uint8Array(sha),v=>v.toString(16).padStart(2,'0')).join('');
        }
        if(!hash){
            if(size>16*1024*1024)flowError('digest',name);
            const data=new Uint8Array(size);
            for(let k=0;k<size;k+=1048576)data.set(new Uint8Array(await read(k,Math.min(1048576,size-k))),k);
            hash=await digest(data);
        }
        return {hash,size,modified};
    }finally{if(stat.source)await rpc('structureClose',{source:stat.source}).catch(()=>{});}
}
async function prerequisites(api,node,files,signal){
    const script=regular(files,node.script,true);
    if(script.size>524288)flowError('script',node.script);
    const data=await api.rpc('editorRead',{server:api.server,path:api.join(api.folder,node.script)},signal);
    if(!data?.text?.trim()||!data.hash||data.text.includes('\0')||data.text.includes('\r')||data.text.startsWith('\ufeff'))flowError('script',node.script);
    const inputs=[];
    for(const name of flowNames(node.inputs))inputs.push([name,await fingerprint(api,regular(files,name,true),signal)]);
    const latest=Math.max(script.modified||0,...inputs.map(([,item])=>item.modified||0));
    return {before:{hash:data.hash,inputs,latest},script:data.text};
}
async function inspectNode(api,plan,node,signal,verify){
    const sub=bind(api,plan,node),files=await list(sub,signal);
    const {before,script}=await prerequisites(sub,node,files,signal);
    if(node.gate!=='job')before.log=await fingerprint(sub,regular(files,node.output,false),signal);
    before.products=[];
    for(const name of flowNames(node.products))before.products.push([name,await fingerprint(sub,regular(files,name,false),signal)]);
    const entry={id:node.id,folder:sub.folder,before,script,verify};
    if(node.engine==='VASP')entry.vasp=await vaspIdentity(sub,signal,{files,known:before.inputs,
        products:verify.flatMap(([,evidence])=>evidence.products)});
    return entry;
}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const fresh=(now,then,limit)=>now?.size>0&&now.hash!==then?.hash&&now.modified>0&&now.modified+999>=limit;
const excerpt=s=>s.trim().split(/\r?\n/).slice(-8).map(v=>v.slice(0,320)).join('\n');
async function observe(api,plan,node,signal){
    const sub=bind(api,plan,node),receipt=plan.receipts[node.id],{before,job}=receipt;
    // A manually recovered ID may later be recycled. Re-check its identity before trusting the gate.
    if(receipt.match){
        const identity=await api.rpc('jobReceipt',{server:api.server,scheduler:plan.scheduler,id:job},signal);
        if(!identity?.directory||!identity.submittedAt)return {state:'identityMissing'};
        if(identity.directory!==sub.folder||identity.directory!==receipt.match.directory)return {state:'identityFolder'};
        if(identity.submittedAt!==receipt.match.submittedAt)return {state:'identityTime'};
    }
    const obs=await api.rpc('jobObservation',{server:api.server,id:job,scheduler:plan.scheduler},signal);
    const row={obs,state:reviewOutcome(node,obs)};
    if(!obs.outcome)return row;
    const files=await list(sub,signal);
    if(obs.outcome!=='completed'){
        const e=regular(files,node.output,false);
        if(e?.size){
            const report=await readEvidence(sub,node.output,signal,{tail:true});
            const hits=diagnoseText(report.text,{tail:true});
            row.excerpt=hits.map(v=>v.text).join('\n')||excerpt(report.text);
            row.unverified=true;
        }
        return row;
    }
    const {before:now}=await prerequisites(sub,node,files,signal);
    if(now.hash!==before.hash||!same(now.inputs,before.inputs))return {...row,state:'changed'};
    const limit=Math.max(before.latest,jobEpoch(obs.start)||0);
    const products=[];
    for(const [name,old] of before.products){
        const f=await fingerprint(sub,regular(files,name,false),signal);
        if(!fresh(f,old,limit))return {...row,state:'product',detail:name};
        products.push([name,f.hash]);
    }
    row.proof={products,job};
    if(node.gate==='job')return row;
    const log=await fingerprint(sub,regular(files,node.output,false),signal);
    if(!log?.size)return {...row,state:'missing',detail:node.output};
    if(!fresh(log,before.log,limit))return {...row,state:'stale',detail:node.output};
    row.proof.log=log.hash;
    const report=await readEvidence(sub,node.output,signal,{tail:true});
    if(report.binary||log.size!==report.size||log.modified!==report.mtime*1000)return {...row,state:'changed'};
    const hits=diagnoseText(report.text,{tail:true});
    row.excerpt=hits.length?hits.map(h=>h.text).join('\n'):excerpt(report.text);
    let runs=[];
    if(node.gate!=='marker'){
        const reader=calculationSource(sub);
        try{
            runs=await reader.read({folder:sub.folder,name:node.output,engine:node.engine},signal);
            row.run=runs.at(-1);
            if(row.run&&(row.run.size!==log.size||row.run.mtime*1000!==log.modified))return {...row,state:'changed'};
        }finally{reader.stop();}
    }
    row.state=reviewOutcome(node,obs,{runs,tail:report.text});
    if(row.state==='passed'){
        const end=await fingerprint(sub,regular(await list(sub,signal),node.output,true),signal);
        if(!same(log,end))return {...row,state:'changed'};
    }
    return row;
}
export async function checkFlow(api,plan,signal,progress=()=>{},only){
    const evidence=Object.create(null);
    for(const n of orderedPlan(plan)){
        const r=plan.receipts[n.id];if(!r||r.uncertain||only&&!only.has(n.id))continue;
        signal.throwIfAborted();progress(n);
        try{evidence[n.id]=await observe(api,plan,n,signal);}
        catch(e){signal.throwIfAborted();evidence[n.id]={state:e.flow||'unavailable',detail:e.where||e.message};}
    }
    return evidence;
}
function ancestors(plan,ids){
    const parents=new Set(),nodes=new Map(orderedPlan(plan).map(n=>[n.id,n]));
    function walk(id){
        const node=nodes.get(id);if(!node)flowError('node');
        for(const p of node.needs)if(!parents.has(p)){parents.add(p);walk(p);}
    }
    ids.forEach(walk);return parents;
}
function proof(evidence,parents){
    return [...parents].map(id=>{
        if(evidence[id]?.state!=='passed')flowError('blocked',id);
        return [id,evidence[id].proof];
    });
}
export async function prepareFlow(api,plan,ids,signal,progress=()=>{},onEvidence){
    if(!ids.length||new Set(ids).size!==ids.length)flowError('selection');
    const parents=ancestors(plan,ids);
    const evidence=await checkFlow(api,plan,signal,progress,parents);
    // Keep the observed prerequisite states even if they block this review.
    if(parents.size&&!signal.aborted)onEvidence?.(evidence);
    const statuses=flowStates(plan,evidence),tasks=[];
    for(const id of ids){
        if(statuses.get(id)?.state!=='ready')flowError('blocked',id);
        const n=plan.nodes.find(n=>n.id===id);progress(n);
        tasks.push(await inspectNode(api,plan,n,signal,proof(evidence,ancestors(plan,[id]))));
    }
    return {server:api.server,version:plan.version,graph:flowFingerprint(plan),tasks};
}
async function watch(api,plan,node,job){
    const {scheduler}=plan;
    const folder=flowPath(plan.root,node.dir);
    const event={type:'submitted',job,scheduler,engine:node.engine,name:node.output,script:node.script};
    recordCase(api.storage,api.server,folder,event);
    if(folder!==plan.root)recordCase(api.storage,api.server,plan.root,{...event,name:node.id});
    try{
        const state=await api.rpc('watchJob',{server:api.server,scheduler,id:job,watch:true,name:node.title,observedState:scheduler==='pbs'?'Q':'PENDING'});
        api.watched?.(state.watched);
        return true;
    }catch{return false;}
}
// A pending scheduler reply owns the version of the saved graph, not
// just one step. Never queue an old dialog's edit behind that reply.
const writing=new Set();
async function withFlowWrite(api,plan,signal,write){
    const key=savedFlowKey(api.server,plan.root);
    signal?.throwIfAborted();
    // Always return a promise, including when a synchronous storage check throws.
    if(globalThis.navigator?.locks)return navigator.locks.request(key,{ifAvailable:true},async lock=>{
        signal?.throwIfAborted();
        if(!lock)flowError('busy');
        return write();
    });
    // Without Web Locks, protect at least the dialogs in this renderer.
    if(writing.has(key))flowError('busy');
    writing.add(key);
    try{return await write();}finally{writing.delete(key);}
}
export function saveFlow(api,plan,signal){
    return withFlowWrite(api,plan,signal,()=>storeFlow(api.storage,api.server,plan));
}
export async function submitFlow(api,plan,prepared,signal,report=()=>{},onEvidence){
    const start=async()=>{
        const {storage,server}=api;
        if(server!==prepared.server||plan.version!==prepared.version||!prepared.tasks?.length||
            flowFingerprint(plan)!==prepared.graph)flowError('changed');
        // Review newly comparable inputs before sending even the first job.
        // The first node is already checked immediately below; keep every
        // per-job recheck because remote files may still change mid-batch.
        const later=prepared.tasks.slice(1).filter(t=>t.vasp && !t.vasp.identity);
        if(later.length){
            const check=await prepareFlow(api,plan,later.map(t=>t.id),signal,undefined,onEvidence);
            const changed=check.tasks.find(t=>t.vasp?.identity);
            if(changed)flowError('changed',changed.id);
        }
        for(const entry of prepared.tasks){
            signal.throwIfAborted();
            if(flowFingerprint(plan)!==prepared.graph||plan.receipts[entry.id])flowError('changed');
            const [next]=(await prepareFlow(api,plan,[entry.id],signal,undefined,onEvidence)).tasks;
            const {vasp,...before}=entry,{vasp:now,...latest}=next;
            if(!same(before,latest) || (vasp?.identity || now?.identity) && !same(vasp,now))flowError('changed',entry.id);
            signal.throwIfAborted();
            const node=plan.nodes.find(n=>n.id===entry.id),sub=bind(api,plan,node),{scheduler}=plan;
            const receipt={before:entry.before,at:Date.now(),uncertain:true};
            plan.receipts[entry.id]=receipt;
            try{storeFlow(storage,server,plan);}catch(e){delete plan.receipts[entry.id];throw e;}
            // Persist the uncertain state before sending. Do not abort a submission in flight.
            let response;
            try{
                response=await api.rpc('submitJob',{server,scheduler,directory:sub.folder,path:api.join(sub.folder,node.script),
                    hash:entry.before.hash,flow:true});
            }catch(e){flowError('uncertain',node.title+' · '+e.message);}
            const job=recognizeSubmission(response?.text,scheduler);
            if(!flowJob(job,scheduler))flowError('uncertain',node.title);
            receipt.job=job;delete receipt.uncertain;
            try{storeFlow(storage,server,plan);}catch{flowError('uncertain',node.title+' · '+job);}
            const ok=await watch(api,plan,node,job);
            report(node,job,ok);
        }
    };
    return withFlowWrite(api,plan,signal,start);
}
// Compare submission, not execution start: queue time can be much longer than this window.
const receiptWindow=120000;
export async function reviewFlowReceipt(api,plan,node,job,signal){
    const current=plan.receipts[node.id],{scheduler}=plan;
    if(!current?.uncertain||!flowJob(job,scheduler)||Object.values(plan.receipts).some(v=>v.job===job))flowError('receipt');
    const expected=bind(api,plan,node).folder;
    const data=await api.rpc('jobReceipt',{server:api.server,scheduler,id:job},signal);
    signal.throwIfAborted();
    const directory=typeof data?.directory==='string'?data.directory:'';
    const submittedAt=Number.isSafeInteger(data?.submittedAt)&&data.submittedAt>0?data.submittedAt:null;
    const issue=!directory||!submittedAt||!Number.isSafeInteger(current.at)||current.at<=0?'identityMissing':
        directory!==expected?'identityFolder':Math.abs(submittedAt-current.at)>receiptWindow?'identityTime':'';
    return {job,scheduler,step:node.id,server:api.server,expected,attemptedAt:current.at,directory,submittedAt,issue};
}
// A receipt action is not Save plan. Apply only the reviewed change to
// the persisted graph, keeping unrelated edits in the open draft.
function storeReceipt(api,plan,node,next){
    const saved=loadFlow(api.storage,api.server,plan.root);
    const id=node.id;
    if(!saved||saved.version!==plan.version||saved.scheduler!==plan.scheduler||
        saved.nodes.find(n=>n.id===id)?.dir!==node.dir||!saved.receipts[id]||
        !same(saved.receipts[id],plan.receipts[id]))flowError('replaced');
    if(!next&&[saved,plan].some(p=>p.nodes.some(n=>p.receipts[n.id]&&n.needs.includes(id))))flowError('downstream');
    orderedPlan(plan);
    const apply=p=>{
        if(next)p.receipts[id]=next;
        else delete p.receipts[id];
    };
    apply(saved);
    storeFlow(api.storage,api.server,saved);
    apply(plan);
    plan.version=saved.version;
}
export function associateFlow(api,plan,node,job,signal,review){
    return withFlowWrite(api,plan,signal,()=>linkReceipt(api,plan,node,job,signal,review));
}
async function linkReceipt(api,plan,node,job,signal,review){
    const r=plan.receipts[node.id];
    const checked=await reviewFlowReceipt(api,plan,node,job,signal);
    if(checked.issue)flowError(checked.issue);
    if(!review||!same(review,checked))flowError('changed');
    const result=await api.rpc('jobObservation',{server:api.server,scheduler:plan.scheduler,id:job},signal);
    if(!result?.state)flowError('receipt');
    signal.throwIfAborted();
    bind(api,plan,node);
    if(r!==plan.receipts[node.id]||!r?.uncertain)flowError('changed');
    const match={directory:checked.directory,submittedAt:checked.submittedAt};
    storeReceipt(api,plan,node,{...r,uncertain:false,job,match});
    await watch(api,plan,node,job);
}
export function resetReceipt(api,plan,node,signal){
    return withFlowWrite(api,plan,signal,()=>storeReceipt(api,plan,node));
}
