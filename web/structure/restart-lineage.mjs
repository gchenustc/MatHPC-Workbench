// Reuse the original per-server lock key. Never persist a submission token, script or INCAR contents.
const prefix='rdt-restart-v1:';
const key=(server,path)=>prefix+JSON.stringify([server,path]);
const jobId=v=>typeof v==='string'&&/^[1-9]\d{0,17}$/.test(v);
const validPath=v=>typeof v==='string'&&v.startsWith('/')&&v.slice(1).split('/').every(x=>/^[a-zA-Z0-9_.@-]{1,240}$/.test(x)&&x!=='.'&&x!=='..');
const fail=restart=>{throw Object.assign(Error(restart),{restart});};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const timestamp=v=>Number.isSafeInteger(v)&&v>0;
export function restartRecord(storage,server,path){
    if(!server||!validPath(path))return;
    const row=JSON.parse(storage.getItem(key(server,path))||'null');
    if(!row||!['created','uncertain','submitted'].includes(row.status)||!/^[a-f0-9]{64}$/.test(row.proof)||
        (row.status==='submitted'&&!jobId(row.job)))return;
    if(row.version===undefined)return {server,path,legacy:true,status:row.status,job:row.job};
    if(row.version!==2||row.server!==server||row.path!==path||!jobId(row.parentJob)||!validPath(row.folder)||
        path.slice(0,path.lastIndexOf('/'))!==row.folder||!timestamp(row.createdAt)||
        !Array.isArray(row.inputs)||row.inputs.length<4||row.inputs.length>7||
        row.inputs.some(f=>!f||typeof f.from!=='string'||typeof f.to!=='string'||!/^[a-f0-9]{64}$/.test(f.digest))||
        (row.status!=='created'&&!timestamp(row.attemptAt))||(row.status!=='submitted'&&row.job!==undefined))return;
    return row;
}
export function restartRecords(storage,server){
    const records=[];
    for(let i=0;i<storage.length;i++){
        const k=storage.key(i);
        if(!k?.startsWith(prefix))continue;
        try{
            const [account,path]=JSON.parse(k.slice(prefix.length));if(account!==server||k!==key(account,path))continue;
            const row=restartRecord(storage,server,path);if(row)records.push(row);
        }catch{} // Invalid local data cannot authorize linking or submitting.
    }
    return records.sort((a,b)=>(b.createdAt||0)-(a.createdAt||0));
}
function update(storage,previous,next){
    const k=key(next.server,next.path);
    if(previous?!same(previous,restartRecord(storage,next.server,next.path)):storage.getItem(k)!==null)fail('changed');
    const data=JSON.stringify(next);
    storage.setItem(k,data);
    if(storage.getItem(k)!==data)fail('changed');
    return next;
}
export function saveRestart(storage,request,snapshot){
    const {server,folder,job:parentJob,state,remaining,tasks,minutes}=request;
    const {path,proof}=snapshot;
    const inputs=snapshot.files.map(({from,to,targetSha256:digest})=>({from,to,digest}));
    return update(storage,null,{version:2,server,folder,parentJob,state,path,proof,inputs,remaining,tasks,minutes,
        createdAt:Date.now(),status:'created'});
}
export function beginRestart(storage,created){
    if(created?.status!=='created'||created.legacy)fail('used');
    return update(storage,created,{...created,status:'uncertain',attemptAt:Date.now()});
}
export function finishRestart(storage,row,job,matchedAt){
    if(row.status!=='uncertain'||!jobId(job)||job===row.parentJob)fail('unknown');
    return update(storage,row,{...row,status:'submitted',job,...(matchedAt?{matchedAt}:{})});
}
function current(api,row,signal){
    signal?.throwIfAborted();
    if(!api.active()||api.server!==row.server||!same(row,restartRecord(api.storage,api.server,row.path)))fail('changed');
}
export async function reviewRestart(api,row,job,signal){
    current(api,row,signal);
    if(row.legacy||row.status!=='uncertain'||!jobId(job)||job===row.parentJob||
        restartRecords(api.storage,row.server).some(v=>v.job===job))fail('candidate');
    const data=await api.rpc('jobReceipt',{server:api.server,scheduler:'slurm',id:job},signal);
    current(api,row,signal);
    if(!timestamp(data?.submittedAt)||!data.directory)fail('unverified');
    if(data.directory!==row.path)fail('directory');
    if(Math.abs(data.submittedAt-row.attemptAt)>120000)fail('time');
    return {job,path:row.path,proof:row.proof,server:api.server,attemptAt:row.attemptAt,submittedAt:data.submittedAt};
}
export async function linkRestart(api,row,job,review,signal){
    if(!review||review.job!==job)fail('changed');
    const fresh=await reviewRestart(api,row,job,signal);
    if(!same(fresh,review))fail('changed');
    const obs=await api.rpc('jobObservation',{server:api.server,scheduler:'slurm',id:job},signal);
    current(api,row,signal);
    if(!obs?.state)fail('unverified');
    return finishRestart(api.storage,row,job,fresh.submittedAt);
}
export async function watchRestart(api,row,signal){
    current(api,row,signal);
    if(row.legacy||row.status!=='submitted'||!jobId(row.job))fail('unverified');
    const result=await api.rpc('watchJob',{server:api.server,scheduler:'slurm',watch:true,id:row.job,name:row.path.split('/').at(-1)},signal);
    if(!result?.watched?.some(v=>v.server===row.server&&v.id===row.job&&(v.scheduler||'slurm')==='slurm'))fail('unverified');
    api.watched?.(result.watched);
}
