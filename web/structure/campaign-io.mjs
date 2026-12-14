import {calculationSource} from './calculation-source.mjs';
import {vaspIdentity} from './vasp-duplicate.mjs';
import {readEvidence} from './case-evidence.mjs';
import {caseName,recordCase} from './case-ledger.mjs';
import {makeRemoteRangeReader} from './input-reader.mjs';
import {digest,groupDigest,manifestName,plannedIssues,plannedSettings,recognizeSubmission,taskScript,validateCampaign} from './campaign.mjs';
const binary=data=>{
    let s='';
    for(let i=0;i<data.length;i+=16384)s+=String.fromCharCode(...data.subarray(i,i+16384));
    return btoa(s);
};
const enc=new TextEncoder();
const sha64=hex=>binary(Uint8Array.from(hex.match(/../g),v=>parseInt(v,16))).replace(/=+$/,'');
function issue(code){throw Object.assign(Error(code),{campaign:code});}
function destination(api){
    if(api.local || !api.active() || !api.folder?.startsWith('/') || /[\0\r\n]/.test(api.folder) ||
        api.folder.split('/').some(v=>v==='.' || v==='..'))issue('target');
}
export async function readCampaign(api,signal){
    const source=await readEvidence(api,manifestName,signal,{max:1024*1024,full:true});
    try{return validateCampaign(JSON.parse(source.text));}
    catch{issue('manifest');}
}
export async function publishCampaign(api,plan,{signal,progress}){
    destination(api);
    const m=validateCampaign(plan.manifest);
    const {server,join,rpc}=api,folder=join(api.folder,m.name);
    const contents=new Map(plan.files.map(f=>[f.name,f.text]));
    if(contents.size!==plan.files.length || contents.get(manifestName)!==JSON.stringify(m,null,2)+'\n')issue('manifest');
    const abort=()=>{signal.throwIfAborted();destination(api);};
    // Do not abort an in-flight write. Recheck cancellation at file boundaries.
    const mkdir=async path=>{abort();await rpc('fileOperation',{op:'mkdir',server,path});};
    const send=async(path,name,text)=>{
        abort();
        const result=await rpc('uploadData',{server,path,policy:'skip',files:[{name,data:binary(enc.encode(text))}]});
        if(result?.done!==1)issue('conflict');
    };
    for(const task of m.tasks)for(const f of task.files){
        const t=contents.get(task.id+'/'+f.name);
        if(typeof t!=='string' || enc.encode(t).length!==f.size || await digest(t)!==f.sha256)issue('changed');
    }
    await mkdir(folder); // mkdir must succeed. Never merge with an existing project.
    let done=0;
    try{
        for(const task of m.tasks){
            const sub=join(folder,task.id);
            await mkdir(sub);
            for(const f of task.files)await send(sub,f.name,contents.get(task.id+'/'+f.name));
            progress?.(++done,m.tasks.length);
        }
        await send(folder,manifestName,contents.get(manifestName));
    }catch(e){e.partialDirectory=folder;throw e;}
    recordCase(api.storage,server,api.folder,{type:'batch',name:m.name,engine:m.engine,count:done});
    return folder;
}
const attemptKey=(api,task)=>'rdt.task.dispatch.v1:'+JSON.stringify([api.server,api.folder,task.id]);
// The exact local record the user saw belongs to one task and one attempt.
// Keep the raw value so that even unreadable legacy records can be compared.
export function dispatchSnapshot(api,task){
    const key=attemptKey(api,task),raw=api.storage.getItem(key);
    if(raw==null)return;
    let record;
    try{record=JSON.parse(raw);}catch{}
    if(!record || typeof record!=='object')record={uncertain:true};
    return {key,raw,record};
}
export function dispatchRecord(api,task){
    return dispatchSnapshot(api,task)?.record;
}
// Without Web Locks, at least protect dialogs sharing this renderer.
const inFlight=new Set();
export async function forgetDispatch(api,task,seen,confirm,signal){
    const key=attemptKey(api,task);
    const matches=()=>{
        const current=dispatchSnapshot(api,task);
        return seen?.key===key && current?.raw===seen.raw && current?.record.uncertain===true && !current.record.job;
    };
    const clear=()=>{
        if(signal.aborted)return 'cancelled';
        if(!matches())return 'changed';
        if(!confirm() || signal.aborted)return 'cancelled';
        if(!matches())return 'changed';
        api.storage.removeItem(key);
        return 'cleared';
    };
    // A queued clear could run against a just-completed or a new attempt.
    if(globalThis.navigator?.locks)return navigator.locks.request(key,{ifAvailable:true},lock=>lock?clear():'busy');
    return inFlight.has(key)?'busy':clear();
}
async function fileDigest(api,name,signal,readText=false){
    if(!caseName(name))issue('manifest');
    const {rpc,server,folder,join}=api,scope={server,path:join(folder,name),noRecent:true};
    const snapshot=await rpc('structureStat',scope,signal),owner={sourceToken:snapshot.source};
    try{
        if(!Number.isSafeInteger(snapshot.size) || snapshot.size<=0 || snapshot.size>128*1024*1024)issue('changed');
        const read=makeRemoteRangeReader(rpc,scope,snapshot,owner,signal);
        if(!readText){
            const hash=await read.prefixDigest(snapshot.size);
            if(hash.byteLength===32)return {hash:Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')};
        }
        if(snapshot.size>12*1024*1024)issue('digest');
        const data=new Uint8Array(snapshot.size);
        for(let i=0;i<data.length;i+=1048576)data.set(new Uint8Array(await read(i,Math.min(1048576,data.length-i))),i);
        return {hash:await digest(data),text:readText?new TextDecoder('utf-8',{fatal:true}).decode(data):undefined};
    }finally{
        if(owner.sourceToken)await rpc('structureClose',{source:owner.sourceToken}).catch(()=>{});
    }
}
async function inspectTask(api,manifest,task,signal,submit=false){
    const folder=api.join(api.folder,task.id);
    const sub={...api,folder};
    const listing=await api.rpc('list',{server:api.server,path:folder,nocache:true,noRecent:true},signal);
    if(listing.truncated || listing.path && listing.path!==folder)issue('target');
    const files=new Map(listing.entries.map(f=>[f.name,f]));
    const regular=name=>{
        const entry=files.get(name);
        return entry && !entry.dir && !entry.link && entry.size>0 ? entry : null;
    };
    if(submit && [task.output,'scheduler.out','scheduler.err'].some(name=>files.has(name)))issue('existing');
    let script,scanInput,latest=0,external,vasp;
    let unknownTime=false;
    const observe=entry=>{
        if(!Number.isFinite(entry.modified) || entry.modified<=0)unknownTime=true;
        else latest=Math.max(latest,entry.modified);
    };
    for(const f of task.files){
        const source=regular(f.name);
        if(!source || source.size!==f.size)issue('changed');
        const scan=f.name==='INCAR' || f.name==='calc.inp';
        const {hash,text}=await fileDigest(sub,f.name,signal,scan || submit && f.name==='run.sh');
        if(scan)scanInput=text;
        if(hash!==f.sha256)issue('changed');
        if(f.name==='run.sh')script=text;
        observe(source);
    }
    if(await groupDigest(manifest.axis,task.value,scanInput,task.files)!==task.group)issue('mismatch');
    if(manifest.engine==='VASP'){
        const pot=regular('POTCAR');
        if(!pot)issue('potential');
        external=(await fileDigest(sub,'POTCAR',signal)).hash;
        observe(pot);
        // Only explicit submission reviews/rechecks, never background collection.
        if(submit){
            const known=task.files.filter(f=>f.name!=='run.sh').map(f=>[f.name,{hash:f.sha256,size:f.size}]);
            known.push(['POTCAR',{hash:external,size:pot.size}]);
            vasp=files.size===listing.entries.length && listing.path===folder?
                await vaspIdentity(sub,signal,{files,known,incar:scanInput}):
                {server:api.server,folder,reason:'folder'};
        }
    }
    if(submit && !script)issue('script');
    const expected=plannedSettings(manifest,task,scanInput);
    // Fixed-cell cutoff sweeps need not report a pressure. Accept this
    // narrower case only for digest-checked static inputs with no pressure tag.
    const fixedCell=!/\b(?:PSTRESS|EXTERNAL_PRESSURE|PRESSURE)\b/i.test(scanInput.replace(/[#!].*/g,''));
    return {folder,output:regular(task.output),latest,script,external,expected,unknownTime,fixedCell,vasp};
}
export async function prepareDispatch(api,manifest,tasks,signal,progress){
    destination(api);validateCampaign(manifest);
    if(!tasks.length || tasks.length>128)issue('count');
    const records=[];
    let command;
    const seen=new Set();
    const list=await api.rpc('list',{server:api.server,path:api.folder,nocache:true,noRecent:true},signal);
    for(const task of tasks){
        if(!manifest.tasks.includes(task) || seen.has(task.id))issue('manifest');
        seen.add(task.id);
        if(dispatchRecord(api,task))issue('sent');
        if(list.path && list.path!==api.folder || !list.entries.some(e=>e.name===task.id && e.dir && !e.link))issue('target');
        const {folder,script,external,vasp}=await inspectTask(api,manifest,task,signal,true);
        // A downloaded manifest must not add directives or conceal a different
        // launch command in one of the variants. All scripts share one body.
        const marker='\nexport OMP_NUM_THREADS='+manifest.resources.threads+'\n';
        if(!script.includes(marker))issue('script');
        const body=script.slice(script.indexOf(marker)+marker.length).trim();
        if(command!=null && body!==command || script!==taskScript(task.id,manifest.resources,body))issue('script');
        command=body;
        const sha=task.files.find(f=>f.name==='run.sh').sha256;
        records.push({folder,script,task,external,hash:sha64(sha),vasp});
        progress?.(records.length,tasks.length);
    }
    return {command,records};
}
export async function dispatchCampaign(api,manifest,prepared,{signal,onResult}){
    destination(api);validateCampaign(manifest);
    const scheduler=manifest.resources.scheduler;
    const submitted=[];
    // Do not send an earlier task if a later, previously unverified task
    // already has a new identity. Keep the locked per-task checks as well.
    const later=prepared.records.slice(1).filter(t=>t.vasp && !t.vasp.identity);
    if(later.length){
        if(later.some(t=>t.vasp.server!==api.server))issue('changed');
        signal.throwIfAborted();
        const check=await prepareDispatch(api,manifest,later.map(t=>t.task),signal);
        if(check.records.some(t=>t.vasp?.identity))issue('changed');
    }
    for(const item of prepared.records){
        const {task,folder,script,hash}=item;
        const run=async()=>{
            signal.throwIfAborted();destination(api);
            if(dispatchRecord(api,task))issue('sent');
            // Re-check all inputs after the user has inspected the script.
            const parent=await api.rpc('list',{server:api.server,path:api.folder,nocache:true,noRecent:true},signal);
            if(!parent.entries.some(e=>e.name===task.id && e.dir && !e.link) || parent.path && parent.path!==api.folder)issue('target');
            const next=await inspectTask(api,manifest,task,signal,true);
            if(item.vasp && (item.vasp.server!==api.server || item.vasp.identity!==next.vasp?.identity))issue('changed');
            if(script!==next.script || folder!==next.folder || item.external!==next.external ||
                !manifest.tasks.includes(task) || hash!==sha64(await digest(script)))issue('changed');
            signal.throwIfAborted();destination(api);
            const key=attemptKey(api,task);
            if(dispatchRecord(api,task))issue('sent');
            api.storage.setItem(key,JSON.stringify({uncertain:true,at:Date.now(),attempt:crypto.randomUUID()}));
            // Never cancel an RPC that may already have issued sbatch/qsub.
            const result=await api.rpc('submitJob',{server:api.server,scheduler,directory:folder,path:api.join(folder,'run.sh'),hash});
            const job=recognizeSubmission(result.text,scheduler);
            if(!job)issue('uncertain');
            const event={job,scheduler,type:'submitted',engine:manifest.engine,name:task.output,script:'run.sh',at:Date.now()};
            api.storage.setItem(key,JSON.stringify({job,scheduler,at:event.at}));
            recordCase(api.storage,api.server,folder,event);
            recordCase(api.storage,api.server,api.folder,{...event,name:task.id});
            submitted.push(event);onResult?.(task,event);
        };
        const key=attemptKey(api,task);
        if(globalThis.navigator?.locks)await navigator.locks.request(key,{signal},run);
        else{
            if(inFlight.has(key))issue('sent');
            inFlight.add(key);
            try{await run();}finally{inFlight.delete(key);}
        }
    }
    return submitted;
}
export async function collectCampaign(api,manifest,{signal,onResult,automatic=false}){
    const m=validateCampaign(manifest),reader=calculationSource(api);
    const result=[];
    // No recursive scans. Only directories listed in the manifest are read.
    const listing=await reader.list(api.folder,signal);
    const allowed=new Set(listing.entries.filter(e=>e.dir && !e.link).map(e=>e.name));
    let remaining=automatic?64*1024*1024:Infinity;
    for(const task of m.tasks){
        signal.throwIfAborted();
        if(!api.active())issue('target');
        const row={task,folder:api.join(api.folder,task.id),issues:[]};
        try{
            if(!allowed.has(task.id))issue('folder');
            const {output,latest,external,expected,unknownTime,fixedCell}=await inspectTask(api,m,task,signal);
            row.comparisonPlan={fixedCell,axis:m.axis,engine:m.engine};
            row.external=external;
            if(!output)issue('missing');
            if(output.size>remaining)issue('budget');
            remaining-=output.size;
            const runs=await reader.read({folder:row.folder,name:task.output,engine:m.engine},signal,
                {autoLimit:automatic?Math.min(32*1024*1024,output.size):0});
            row.output=runs.at(-1);
            if(row.output && row.output.size!==output.size)issue('partial');
            const peers=m.tasks.filter(t=>t.variant===task.variant).map(t=>t.value);
            row.issues=plannedIssues(task,row.output,{expected,peers,axis:m.axis,
                stale:output.modified>0 && output.modified<latest,spliced:runs.length>1});
            if(unknownTime || !(output.modified>0))row.issues.push('unknownTime');
            else if(row.output?.mtime>0 && row.output.mtime*(api.local?1:1000)!==output.modified)row.issues.push('replaced');
        }catch(e){
            signal.throwIfAborted();
            row.issues=[e.campaign || (e.large?'budget':'unreadable')];
            if(!e.campaign)row.error=e.message;
        }finally{reader.stop();}
        result.push(row);onResult?.(row,result.length);
    }
    return result;
}
