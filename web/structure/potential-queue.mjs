// One active model worker per application window. No credential, source
// handle, or file name is kept in the opt-in local job journal.
import {calculatorWorker} from './potential-library.mjs';
import {resultArchive,resultFromRun,openResult} from './potential-results.mjs';
import {checkComparisonInput} from './potential-comparison-output.mjs';
import {committee,modelSlots} from './potential-model-match.mjs';
import {potentials,composition} from './energy-calculator.mjs';
import {prepareComparison,sharedFrame,pendingLimit,checkMember,sharedDigest,checkSharedLink,comparisonDataDigest,terminalState,
  checkedVelocityStart,checkGroupFrames,checkGroupRetry} from './potential-comparison.mjs';

export function jobStore(factory=globalThis.indexedDB){
  const dbName='rdt-potential-jobs-v1';
  const execute=async (write,fn)=>{
    if(!factory)throw Error('IndexedDB');
    const db=await new Promise((resolve,reject)=>{
      const q=factory.open(dbName,1);
      q.onupgradeneeded=()=>{
        dbStores.forEach(name=>q.result.createObjectStore(name,{keyPath:'id'}));
      };
      q.onsuccess=()=>resolve(q.result);q.onerror=q.onblocked=()=>reject(q.error??Error(dbName));
    });
    try{
      return await new Promise((resolve,reject)=>{
        const tx=db.transaction(dbStores,write?'readwrite':'readonly');
        const request=fn(...dbStores.map(name=>tx.objectStore(name)));
        tx.oncomplete=()=>resolve(request?.result);tx.onabort=()=>reject(tx.error);
      });
    }finally{db.close();}
  };
  const dbStores=['jobs','payload'];
  return {
    list:()=>execute(false,jobs=>jobs.getAll()),
    read:id=>execute(false,(_,payload)=>payload.get(id)),
    drop:id=>execute(true,(jobs,payload)=>{jobs.delete(id);payload.delete(id);}),
    put:(entry,body)=>execute(true,(jobs,payload)=>{jobs.put(entry);payload.put({...body,id:entry.id});})
  };
}
const abortError=()=>new DOMException('Cancelled','AbortError');
const brief=j=>({id:j.id,created:j.created,mode:j.mode,model:j.model,sites:j.sites,state:j.state,
  bytes:j.bytes??0,elapsed:j.elapsed??0,composition:j.composition,...(j.group?{group:j.group}:{})});
const mismatch=()=>Object.assign(Error('本机任务摘要与记录不符。请核对已导出的结果包或重新选择结构。'),{
  code:'jobMismatch',english:'The local job record does not match its summary. Check an exported archive or select the structure again.'
});
// Only restore fields owned by the list. In particular, input, shared and
// packet belong to the payload store, never to the searchable header.
function restoredHeader(entry){
  const j=brief(entry),g=j.group;
  if(!Number.isFinite(j.elapsed)||j.elapsed<0)j.elapsed=0;
  if(!Number.isFinite(j.bytes)||j.bytes<0)j.bytes=0;
  j.created=typeof j.created==='string'&&Number.isFinite(Date.parse(j.created))?new Date(j.created).toISOString():'';
  for(const key of ['mode','model','composition']){
    if(j[key]!=null&&typeof j[key]!=='string'){delete j[key];j.invalidHeader=true;}
  }
  if(g&&(!g.id||typeof g.id!=='string'||!Array.isArray(g.models)||g.models.length<2||
      g.models.length>pendingLimit||!Number.isInteger(g.index)||!g.models[g.index]||
      !Array.from(g.models).every(m=>typeof m?.id==='string'&&typeof m.name==='string')||
      typeof g.mode!=='string'||j.mode!=null&&j.mode!==g.mode||j.model!=null&&j.model!==g.models[g.index].id)){
    delete j.group;j.invalidHeader=true;
  }
  return j;
}
// Older journals lack some list fields. Verify all available identity fields
// without asking for an installed model to inspect an archived result.
function checkIdentity(j,body,settings,initial,packet){
  if(j.invalidHeader||body.id!=null&&body.id!==j.id||!j.group&&body.shared||
    packet&&(packet.id!==j.id||j.created&&packet.created!==j.created)||
    j.mode!=null&&j.mode!==settings.mode||
    j.model!=null&&j.model!==(settings.model??packet?.models?.[0]?.id)||
    j.sites!=null&&j.sites!==initial?.atoms?.length||
    j.composition&&(!Array.isArray(initial?.atoms)||j.composition!==composition(initial)))throw mismatch();
  if(packet){
    const link=settings.comparison;
    if((j.group||link)&&(j.group?.id!==link?.groupId||j.group?.index!==link?.index))throw mismatch();
  }
}
function checkedInput(frame,settings,extra,validation){
  const clean=sharedFrame;
  const frames=extra?.frames?.map(clean);
  // Bookkeeping must never change the integrator or its checkpoint digest.
  const start=checkedVelocityStart(frame,settings,validation);
  // Never serialize source metadata, File references or arbitrary atom fields
  // that may be attached to the original input frame.
  const sanitized=start?{...settings,payload:{...settings.payload,frame:null}}:settings;
  const {parents=extra?.parents,...copy}=structuredClone(sanitized);
  const source=clean(frame);
  // The integrator payload can already be drift-corrected. Snapshot the
  // normalized values selected by the user, without labels or file handles.
  if(start){
    if(start.source){
      source.velocityUnit='angstrom/fs';
      source.atoms.forEach((a,i)=>{a.velocity=start.source.atoms[i].velocity.slice();});
    }
    const prepared=sharedFrame(start.prepared);
    prepared.velocityUnit='angstrom/fs';
    prepared.atoms.forEach((a,i)=>{a.velocity=start.prepared.atoms[i].velocity.slice();});
    copy.payload.frame=prepared;
  }
  return {frame:source,settings:copy,...(parents?{parents:structuredClone(parents)}:{}),...(extra?.initial?{initial:clean(extra.initial)}:{}),
    ...(extra?.output?{output:structuredClone(extra.output)}:{}),...(frames?.length?{frames}:{})};
}
function stamp(settings){
  const ids=settings.model==='both'?[settings.firstModel??'nep89',settings.secondModel??'mattersim']:[settings.model];
  if(committee(settings))ids.push(...modelSlots(settings).slice(1).map(key=>settings[key]));
  return ids.map(id=>[id,potentials[id]?.digest]);
}
export function createQueue({executor=calculatorWorker,store=jobStore()}={}){
  const jobs=[],listeners=new Set();
  let active=null;
  // Progress notifications can redraw the queue during an asynchronous
  // IndexedDB request. Guard the job itself, independently of its buttons.
  const actions=new WeakSet(),restores=new Set();
  async function exclusive(j,operation){
    if(actions.has(j))throw Object.assign(Error('正在处理此任务，请稍候。'),{
      code:'jobBusy',english:'A request for this job is already in progress.'
    });
    actions.add(j);
    try{notify();return await operation(j);}finally{actions.delete(j);notify();}
  }
  // The public queue API is synchronous. Await one digest for the whole
  // group before persisting any job or starting its calculator.
  const preparing=new WeakMap();
  async function ready(shared){
    const failure=await preparing.get(shared);
    if(failure)throw failure;
  }
  function notify(j){for(const fn of listeners)fn(j);}
  const retained=async (j,body,metadata=brief(j))=>{
    if(!j.keep)return;
    const pending=(j.writing??Promise.resolve()).then(async()=>{
      if(preparing.has(j.shared))await ready(j.shared);
      await store.put(metadata,j.group?{...body,shared:j.shared}:body);
      // A later successful write replaces the whole journal entry atomically.
      delete j.notSaved;
    });
    j.writing=pending.catch(()=>{j.notSaved=true;});
    await j.writing;
  };
  async function pump(){
    if(active)return;
    const j=jobs.find(item=>item.state==='queued');
    if(!j)return;
    const start=performance.now(),abort=new AbortController();
    active=j;j.abort=abort;j.state='running';
    notify(j);
    try{
      if(preparing.has(j.shared))await ready(j.shared);
      await retained(j,{input:j.input,versions:j.versions});
      abort.signal.throwIfAborted();
      const run=await executor(j.input,{signal:abort.signal,onProgress:info=>{
        if(j.state==='running'){j.progress=info;notify(j);}
      }});
      abort.signal.throwIfAborted();
      if(j.input.output)run.settings={...run.settings,output:j.input.output};
      if(j.group){
        const comparison={groupId:j.group.id,index:j.group.index,inputDigest:await sharedDigest(j.shared)};
        run.settings={...run.settings,comparison};
      }
      if(j.input.parents)run.settings={...run.settings,parents:j.input.parents};
      const packet=resultFromRun(run,j.input.initial??j.input.frame,{id:j.id,created:j.created});
      if(j.group)checkMember(j.group,j.shared,j.group.index,packet);
      j.packet=packet;j.elapsed=performance.now()-start;
      if(j.keep){
        try{
          const blob=await resultArchive(packet);
          abort.signal.throwIfAborted();
          j.bytes=blob.size;
          await retained(j,{blob},{...brief(j),state:'done'});
        }catch(e){if(abort.signal.aborted)throw abortError();j.notSaved=true;}
      }
      abort.signal.throwIfAborted();
      j.state='done';j.progress={fraction:1};j.input=null;
    }catch(e){
      j.state=abort.signal.aborted?'cancelled':'failed';j.error=e;j.packet=null;
      j.bytes=0;j.elapsed=performance.now()-start;
      await retained(j,{input:j.input,versions:j.versions});
    }finally{
      j.elapsed=performance.now()-start;j.abort=null;active=null;notify(j);queueMicrotask(pump);
    }
  }
  function checkSpace(n){
    const free=pendingLimit-jobs.filter(j=>['running','queued'].includes(j.state)).length;
    if(free<n)throw Object.assign(Error('队列上限为 '+pendingLimit+' 个任务，还可加入 '+free+' 个。请等待、取消部分任务或减少对比势。'),
      {english:'Only '+free+' of '+pendingLimit+' queue slots left. Wait, cancel jobs or compare fewer models.'});
  }
  function prepare({frame,settings,extra,keep=false},validation){
    const input=checkedInput(frame,settings,extra,validation),versions=stamp(input.settings);
    if(versions.some(([,s])=>!s))throw Object.assign(Error('无效的模型版本。'),{english:'Invalid model version.'});
    const initial=input.initial??input.frame;
    const j={id:crypto.randomUUID(),created:new Date().toISOString(),input,versions,keep,
      sites:initial.atoms.length,composition:composition(initial),state:'queued',mode:settings.mode,model:settings.model};
    return j;
  }
  function register(list){
    // Validate and clone the complete group before making any member visible.
    jobs.push(...list);
    for(const j of list)void retained(j,{input:j.input,versions:j.versions});
    notify(list[0]);queueMicrotask(pump);
  }
  function enqueue(config){
    checkSpace(1);
    const job=prepare(config);register([job]);return job;
  }
  function enqueueGroup(config){
    const {settings,frame,extra}=config;
    checkSpace(settings.length);
    const {shared,group}=prepareComparison(settings,extra?.frames??[frame],extra?.output);
    const list=settings.map((s,index)=>({...prepare({...config,settings:s},{shared}),group:{...group,index},shared}));
    for(const j of list)checkGroupFrames(shared,j.input);
    if(typeof settings[0].payload==='string')
      preparing.set(shared,comparisonDataDigest(settings[0]).then(digest=>{
        shared.settings.dataDigest=digest;preparing.delete(shared);
      },error=>error));
    register(list);return list;
  }
  async function comparison(id){
    const members=jobs.filter(j=>j.group?.id===id);
    if(!members.length)throw Error('Unavailable comparison');
    const states=members.map(j=>j.state);
    function checkCurrent(){
      const current=jobs.filter(j=>j.group?.id===id);
      if(current.length!==members.length||members.some((j,i)=>j!==current[i]||j.state!==states[i]||actions.has(j)||!terminalState(j.state)))
        throw Object.assign(Error('对比中的任务已变化或仍在运行。请在完成后重新打开对比。'),{
          code:'comparisonChanged',english:'The jobs have changed or are still running. Reopen the comparison once they finish.'
        });
    }
    checkCurrent();
    const {index:slot,...group}=members[0].group;
    let shared=members.find(j=>j.shared)?.shared;
    if(preparing.has(shared))await ready(shared);
    const entries=[];
    let fallback,digest;
    // Cold journals contain a copy of the common input in each member.
    // Read each body at most once. Prefer a copy attested by its own result,
    // retaining a validated fallback for groups with no successful members.
    for(const index of group.models.keys()){
      const j=members.find(item=>item.group.index===index);
      if(!j){entries.push({state:'removed'});continue;}
      const entry={state:j.state,id:j.id,error:j.error};
      entries.push(entry);
      if(j.state!=='done'&&shared)continue;
      let body;
      try{
        if(!j.packet)body=await store.read(j.id);
        if(j.state==='done')entry.packet=j.packet??await storedPacket(j,body);
      }catch(error){
        if(j.state==='done'){entry.state='unreadable';entry.error=error;}
      }
      if(shared||!body?.shared)continue;
      try{
        checkComparisonInput(group,body.shared);
        fallback??=body.shared;
        if(entry.packet){
          checkMember(group,body.shared,index,entry.packet);
          const hash=await sharedDigest(body.shared);
          checkSharedLink(entry.packet,hash);
          shared=body.shared;digest=hash;
        }
      }catch{ /* Another copy can still verify this packet. */ }
    }
    checkCurrent();
    shared??=fallback;
    if(!shared)throw Object.assign(Error('缺少可核验的共同输入，请单独打开各势结果。'),{
      code:'comparisonMissing',english:'Shared input unavailable. Open each model result separately.'
    });
    digest??=await sharedDigest(shared);
    for(const [index,entry] of entries.entries()){
      if(!entry.packet)continue;
      try{
        checkMember(group,shared,index,entry.packet);checkSharedLink(entry.packet,digest);
      }catch(error){entry.state='unreadable';entry.error=error;delete entry.packet;}
    }
    checkCurrent();
    return {group,shared,entries};
  }
  async function restore(){
    const removed=new Set();
    restores.add(removed);
    let saved;
    try{saved=await store.list();}finally{restores.delete(removed);}
    const known=new Set(jobs.map(j=>j.id));
    for(const entry of saved){
      if(!entry?.id||typeof entry.id!=='string'||removed.has(entry.id)||known.has(entry.id))continue;
      known.add(entry.id);
      // Queued/running entries were left unfinished when the window closed.
      // Preserve explicit outcomes for both standalone jobs and group members.
      const state=['done','cancelled','failed'].includes(entry.state)?entry.state:'interrupted';
      jobs.push({...restoredHeader(entry),keep:true,state,...(state==='done'?{}:{bytes:0})});
    }
    notify();
  }
  async function resume(j){
    if(!jobs.includes(j)||!['interrupted','cancelled','failed'].includes(j.state))throw Error('Unavailable job');
    checkSpace(1);
    const body=(j.input?j:await store.read(j.id))??{};
    const {input,versions,shared}=body;
    if(!input?.frame||!input.settings)throw Object.assign(Error('重跑所需的本机输入缺失，请重新选择结构并新建计算。'),{
      code:'missingInput',english:'Saved input missing. Choose the structure and start a new calculation.'
    });
    checkIdentity(j,body,input.settings,input.initial??input.frame);
    if(JSON.stringify(versions)!==JSON.stringify(stamp(input.settings)))throw Object.assign(
      Error('模型版本已变化。请选择原版本或新建任务。'),{english:'Model version changed. Select the original version or start a new job.'});
    if(j.group){
      // The retried member retains the original slot. Do not create another
      // result with the same model in this comparison.
      if(preparing.has(shared))await ready(shared);
      const safe=checkedInput(input.frame,input.settings,input,{journal:true,shared});
      const sibling=jobs.find(k=>k!==j&&k.group?.id===j.group.id);
      const original=sibling&&(sibling.shared??(await store.read(sibling.id))?.shared);
      await checkGroupRetry(j.group,shared,safe,original);
      if(!jobs.includes(j)||!['interrupted','cancelled','failed'].includes(j.state))throw Error('Unavailable job');
      checkSpace(1);
      // Old comparison headers can predate the creation time and counters.
      // A new result needs an ISO time even when reusing that original slot.
      const initial=safe.initial??safe.frame;
      Object.assign(j,{input:safe,versions,shared,state:'queued',error:null,progress:null,elapsed:0,bytes:0,
        created:j.created||new Date().toISOString(),mode:safe.settings.mode,model:safe.settings.model,
        sites:initial.atoms.length,composition:composition(initial)});
      void retained(j,{input:safe,versions});notify(j);queueMicrotask(pump);return j;
    }
    checkSpace(1);
    const job=prepare({...input,extra:input,keep:j.keep},{journal:true});
    register([job]);return job;
  }
  function checkReadable(j){
    if(!jobs.includes(j)||actions.has(j))throw Object.assign(Error('此任务正被移除或已移除。'),{
      code:'jobChanged',english:'This job is being removed or has been removed.'
    });
    if(j.state!=='done')throw Error('Incomplete job');
  }
  async function packet(j){
    checkReadable(j);
    if(j.packet)return j.packet;
    return storedPacket(j,await store.read(j.id));
  }
  async function storedPacket(j,body){
    checkReadable(j);
    if(!body?.blob)throw Object.assign(Error('找不到此任务在本机保存的结果，请打开已导出的结果包。'),{
      code:'missingResult',english:'Local result missing. Open an exported result archive.'
    });
    const loaded=await openResult(body.blob);
    checkReadable(j);
    checkIdentity(j,body,loaded.settings,loaded.initial,loaded);
    return loaded;
  }
  async function drop(j){
    if(!jobs.includes(j)||j.state==='running'||j.state==='queued')return;
    await j.writing;
    if(j.keep)await store.drop(j.id);
    for(const removed of restores)removed.add(j.id);
    const idx=jobs.indexOf(j);if(idx!==-1)jobs.splice(idx,1);
    notify(j);
  }
  function cancel(j){
    if(j===active)j.abort.abort();
    else if(jobs.includes(j)&&j.state==='queued'){
      j.state='cancelled';void retained(j,{input:j.input,versions:j.versions});notify(j);
    }
  }
  return {enqueue,enqueueGroup,comparison,restore,resume:j=>exclusive(j,resume),drop:j=>exclusive(j,drop),
    busy:j=>actions.has(j),cancel,packet,get jobs(){return jobs.slice().sort((a,b)=>b.created.localeCompare(a.created));},
    subscribe(fn,signal){listeners.add(fn);signal?.addEventListener('abort',()=>listeners.delete(fn),{once:true});return ()=>listeners.delete(fn);}};
}
export const potentialQueue=createQueue();
