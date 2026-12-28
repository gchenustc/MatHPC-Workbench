import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createQueue} from '../web/structure/potential-queue.mjs';
import {checkFrame} from '../web/structure/potential-check.mjs';
import {potentials} from '../web/structure/energy-calculator.mjs';

const frame=checkFrame('nep89');
const settings={mode:'single',model:'nep89',minPercent:90,maxPercent:110,steps:3,externalGPa:0};
const clone=x=>structuredClone(x);
function makeRun(input){
  const f=input.frame,m=potentials.nep89,n=f.atoms.length;
  const cell=f.cell,[a,b,c]=cell;
  const volume=Math.abs(a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]));
  const result={frame:clone(f),modelId:'nep89',model:m.name,modelTag:m.tag,modelVersion:m.version,modelDigest:m.digest,
    energy:-n,forces:f.atoms.map(()=>[0,0,0]),energies:f.atoms.map(()=>-1),stress:[[0,0,0],[0,0,0],[0,0,0]],
    volume,pressure:0,warnings:[],minDistance:1,charge:null,multiplicity:null};
  return {settings:input.settings,series:[[result]],summaries:[{points:[{step:0}],status:'completed'}],tables:{}};
}
function controlledExecutor(){
  const calls=[];
  const executor=(input,{signal})=>new Promise((resolve,reject)=>{
    const call={input,resolve:()=>resolve(makeRun(input)),reject};calls.push(call);
    signal.addEventListener('abort',()=>reject(new DOMException('Cancelled','AbortError')),{once:true});
  });
  return {executor,calls};
}
async function until(fn){for(let i=0;i<100;i++){if(fn())return;await new Promise(r=>setTimeout(r,1));}assert.fail('condition timed out');}
const storage=()=>{
  const entries=new Map(),payload=new Map(),puts=[],drops=[];
  return {entries,payload,puts,drops,
    async list(){return [...entries.values()].map(clone);},
    async read(id){return payload.get(id);},
    async put(entry,body){puts.push(entry.id);entries.set(entry.id,clone(entry));payload.set(entry.id,clone(body));},
    async drop(id){drops.push(id);entries.delete(id);payload.delete(id);}
  };
};
const enqueue=q=>q.enqueue({frame,settings,keep:true,composition:'Si2'});

test('one active job, FIFO queue, queued cancel and active cancel advance the queue',async()=>{
  const {executor,calls}=controlledExecutor(),q=createQueue({executor,store:null});
  const a=enqueue(q),b=enqueue(q),c=enqueue(q);
  await until(()=>calls.length===1&&a.state==='running');
  assert.equal(b.state,'queued');assert.equal(c.state,'queued');
  q.cancel(c);assert.equal(c.state,'cancelled');
  const d=enqueue(q);q.cancel(a);
  await until(()=>calls.length===2&&b.state==='running');
  assert.equal(calls[1].input,b.input,'FIFO must start the older queued job first');
  assert.equal(a.state,'cancelled');
  calls[1].resolve();await until(()=>calls.length===3&&d.state==='running');
  assert.equal(calls[2].input,d.input);
  calls[2].resolve();await until(()=>d.state==='done');
  assert.equal((await q.packet(d)).id,d.id);
  assert.deepEqual(q.jobs.map(j=>j.id).sort(),[a.id,b.id,c.id,d.id].sort());
});

test('without persistence there are zero store calls and completed data remains in memory',async()=>{
  const calls=[];
  const q=createQueue({store:null,executor:async input=>{calls.push(input);return makeRun(input);}});
  const j=q.enqueue({frame,settings,keep:false});
  await until(()=>j.state==='done');
  assert.equal(calls.length,1);
  assert.equal((await q.packet(j)).id,j.id);
  assert.equal(j.notSaved,undefined);
});

test('persist failures do not discard the in-memory result',async()=>{
  const store={list:async()=>[],read:async()=>undefined,drop:async()=>{},put:async()=>{throw Error('disk full');}};
  const q=createQueue({store,executor:async input=>makeRun(input)});
  const j=enqueue(q);await until(()=>j.state==='done');
  assert.equal(j.notSaved,true);
  assert.equal((await q.packet(j)).id,j.id);
});

test('another queue restores a finished packet and resumes interrupted jobs only with matching model versions',async()=>{
  const store=storage(),{executor,calls}=controlledExecutor(),q=createQueue({store,executor});
  const done=enqueue(q);await until(()=>calls.length===1);calls[0].resolve();await until(()=>done.state==='done');
  assert.ok(store.payload.get(done.id)?.blob);
  const reopened=createQueue({store,executor:async input=>makeRun(input)});
  await reopened.restore();
  const restored=reopened.jobs.find(j=>j.id===done.id);
  assert.equal(restored.state,'done');assert.equal(restored.packet,undefined);
  assert.equal((await reopened.packet(restored)).id,done.id);

  const interrupted=enqueue(q);
  await until(()=>calls.length===2&&interrupted.state==='running');
  // Capture the journal while the executor is still active, as after a crash.
  const next=createQueue({store,executor:async input=>makeRun(input)});await next.restore();
  q.cancel(interrupted);
  await until(()=>interrupted.state==='cancelled');await interrupted.writing;
  const pending=next.jobs.find(j=>j.id===interrupted.id);
  assert.equal(pending.state,'interrupted');
  const body=store.payload.get(pending.id);body.versions=[['nep89','not-current']];store.payload.set(pending.id,body);
  await assert.rejects(next.resume(pending),/模型版本已变化/);
});

test('journal distinguishes cancellation and failure from unfinished jobs without retaining exception details',async()=>{
  const store=storage(),{executor,calls}=controlledExecutor(),q=createQueue({store,executor});
  const first=enqueue(q),queued=enqueue(q),failed=enqueue(q);
  q.cancel(queued);
  await until(()=>calls.length===1);
  q.cancel(first);
  await until(()=>calls.length===2);
  calls[1].reject(Error('private-source-location'));
  await until(()=>failed.state==='failed');
  await Promise.all([first.writing,queued.writing,failed.writing]);
  assert.ok(!JSON.stringify(await store.list()).includes('private-source-location'));
  const reopened=createQueue({store,executor:async input=>makeRun(input)});
  await reopened.restore();
  const original=[first,queued,failed].map(old=>reopened.jobs.find(j=>j.id===old.id));
  assert.deepEqual(original.map(j=>j.state),['cancelled','cancelled','failed']);
  const retry=await reopened.resume(original[2]);
  assert.notEqual(original[2].id,retry.id);
  await until(()=>retry.state==='done');
  assert.equal(original[2].state,'failed');
  assert.equal((await reopened.packet(retry)).id,retry.id);
});

test('a successful final write clears transient storage errors and a cancelled save leaves no archive bytes',async()=>{
  const store=storage(),put=store.put,storing=Promise.withResolvers(),gate=Promise.withResolvers();
  let count=0;
  store.put=async(h,b)=>{if(++count===1)throw Error('temporary failure');return put(h,b);};
  const q=createQueue({store,executor:async input=>makeRun(input)});
  const ok=enqueue(q);await until(()=>ok.state==='done');
  assert.equal(store.entries.get(ok.id).state,'done');
  assert.equal(ok.notSaved,undefined);
  store.put=async(h,b)=>{
    if(h.state==='done'){storing.resolve();await gate.promise;}
    return put(h,b);
  };
  const late=enqueue(q);
  await storing.promise;q.cancel(late);gate.resolve();
  await until(()=>late.state==='cancelled');await late.writing;
  assert.equal(late.bytes??0,0);assert.equal(late.packet,null);
  assert.equal(store.entries.get(late.id).bytes,0);
  assert.equal(store.entries.get(late.id).state,'cancelled');
  assert.ok(store.payload.get(late.id).input);
  assert.equal(store.payload.get(late.id).blob,undefined);
});

test('drop removes exactly one finished task and its stored archive',async()=>{
  const store=storage(),q=createQueue({store,executor:async input=>makeRun(input)});
  const one=enqueue(q);await until(()=>one.state==='done');
  const two=enqueue(q);await until(()=>two.state==='done');
  const before=new Set(store.payload.keys());assert.equal(before.size,2);
  await q.drop(one);
  assert.equal(store.payload.has(one.id),false);assert.equal(store.entries.has(one.id),false);
  assert.equal(store.payload.has(two.id),true);assert.equal(store.entries.has(two.id),true);
  assert.deepEqual(store.drops,[one.id]);
  assert.equal(q.jobs.some(j=>j.id===one.id),false);
});

test('a delayed result read must not publish a deleted job or one currently being removed',async()=>{
  const store=storage(),seed=createQueue({store,executor:async input=>makeRun(input)});
  const j=enqueue(seed);await until(()=>j.state==='done');
  const q=createQueue({store});await q.restore();
  const job=q.jobs[0],read=store.read,gate=Promise.withResolvers(),begun=Promise.withResolvers();
  store.read=async id=>{const body=await read(id);begun.resolve();await gate.promise;return body;};
  const pending=q.packet(job);
  await begun.promise;
  const remove=store.drop,waiting=Promise.withResolvers();
  store.drop=async id=>{await waiting.promise;await remove(id);};
  const deleting=q.drop(job);
  gate.resolve();
  await assert.rejects(pending,e=>e.code==='jobChanged');
  waiting.resolve();await deleting;
  await assert.rejects(q.packet(job),e=>e.code==='jobChanged');
});

test('parent links remain result metadata and do not change integrator controls',async()=>{
  const {executor,calls}=controlledExecutor(),store=storage(),q=createQueue({executor,store});
  const parents=[{frame:3,job:crypto.randomUUID()}],expected=clone(parents);
  const job=q.enqueue({frame,settings:{...settings,parents},keep:true,composition:'Si2'});
  parents[0].frame=8;
  await until(()=>calls.length===1);
  assert.deepEqual(calls[0].input.settings,settings);
  assert.deepEqual(calls[0].input.parents,expected);
  calls[0].resolve();
  await until(()=>job.state==='done');
  assert.deepEqual(job.packet.settings.parents,expected);
  await until(()=>store.payload.get(job.id)?.packet!=null||store.entries.get(job.id)?.state==='done');
  const restored=createQueue({executor,store});
  await restored.restore();
  assert.deepEqual((await restored.packet(restored.jobs[0])).settings.parents,expected);
});

async function recoverOne(store){
  const first=createQueue({store,executor:async()=>assert.fail('cancelled before start')});
  const job=enqueue(first);first.cancel(job);await job.writing;
  const next=createQueue({store,executor:async input=>makeRun(input)});
  await next.restore();
  return [next,next.jobs[0]];
}

test('a missing retry body is reported separately from an incompatible model',async()=>{
  const store=storage(),[q,j]=await recoverOne(store);
  store.payload.delete(j.id);
  await assert.rejects(q.resume(j),e=>e.code==='missingInput'&&!!e.english);
  assert.equal(q.jobs.length,1);assert.equal(q.busy(j),false);
  assert.equal(j.state,'cancelled');
});

test('a slow journal read can start only one retry and cannot race removal',async()=>{
  const store=storage(),[q,source]=await recoverOne(store);
  const gate=Promise.withResolvers(),read=store.read;
  store.read=async id=>{await gate.promise;return read(id);};
  const first=q.resume(source),second=q.resume(source),removal=q.drop(source);
  const results=Promise.allSettled([first,second,removal]);
  gate.resolve();
  const [one,two,drop]=await results;
  assert.equal(one.status,'fulfilled');
  assert.equal(two.reason?.code,'jobBusy');
  assert.equal(drop.reason?.code,'jobBusy');
  await until(()=>one.value.state==='done');
  assert.equal(q.jobs.length,2);
  assert.ok(store.entries.has(source.id));
});

test('a job being removed cannot be restarted and failed removals release the controls',async()=>{
  const store=storage(),[q,j]=await recoverOne(store);
  const drop=store.drop,gate=Promise.withResolvers();
  store.drop=async()=>{await gate.promise;throw Error('disk unavailable');};
  const removal=q.drop(j);
  const attempt=q.resume(j);
  const results=Promise.allSettled([removal,attempt]);
  gate.resolve();
  const [failed,retry]=await results;
  assert.match(failed.reason.message,/disk unavailable/);
  assert.equal(retry.reason?.code,'jobBusy');
  assert.equal(q.jobs.length,1);
  store.drop=drop;
  await q.drop(j);
  assert.equal(q.jobs.length,0);
  assert.equal(store.entries.size,0);
});

test('restoring an older journal snapshot cannot bring a removed job back',async()=>{
  const store=storage(),[q,j]=await recoverOne(store),gate=Promise.withResolvers();
  const before=await store.list();
  store.list=async()=>{await gate.promise;return before;};
  const restore=q.restore();
  await q.drop(j);
  gate.resolve();await restore;
  assert.equal(store.entries.size,0);
  assert.equal(q.jobs.length,0);
});

test('a stored retry must identify the same job, task, model and input before invoking the worker',async()=>{
  const store=storage(),[,original]=await recoverOne(store);
  const {id}=original,entry=clone(store.entries.get(id)),payload=clone(store.payload.get(id));
  assert.equal(entry.composition,'CSi','derive composition from sites rather than the passed Si2 label');
  const mismatched=e=>e?.code==='jobMismatch'&&!!e.english;
  let calls=0;
  for(const [header,body] of [
    [{mode:'nve'},{}],[{model:'mattersim'},{}],[{sites:3},{}],[{composition:'Mg2'},{}],
    [{},{id:crypto.randomUUID()}],[{},{shared:{}}],[{group:{id:'broken',index:5,models:[]}},{}]
  ]){
    store.entries.set(id,{...entry,...header});store.payload.set(id,{...payload,...body});
    const q=createQueue({store,executor:async input=>{calls++;return makeRun(input);}});
    await q.restore();const j=q.jobs[0];
    await assert.rejects(q.resume(j),mismatched);
    assert.equal(j.state,'cancelled');assert.equal(q.busy(j),false);
    assert.equal(calls,0);assert.equal(q.jobs.length,1);
  }
});

test('a saved result cannot be relabelled by a stale queue header or opened from an injected cache',async()=>{
  const store=storage(),q=createQueue({store,executor:async i=>makeRun(i)});
  const job=enqueue(q);await until(()=>job.state==='done');
  const entry=clone(store.entries.get(job.id));
  for(const diff of [{mode:'npt'},{model:'mattersim'},{sites:4},{composition:'He'},{created:new Date(0).toISOString()}]){
    store.entries.set(job.id,{...entry,...diff,packet:job.packet});
    const cold=createQueue({store});await cold.restore();
    const j=cold.jobs[0];
    assert.equal(j.packet,undefined,'queue rows do not supply results');
    await assert.rejects(cold.packet(j),e=>e.code==='jobMismatch'&&!!e.english);
  }
});

test('old journal headers can lack optional fields without hiding newer jobs or exposing stale cached inputs',async()=>{
  const store=storage(),[,older]=await recoverOne(store);
  const q=createQueue({store,executor:async i=>makeRun(i)}),job=enqueue(q);
  await until(()=>job.state==='done');
  const key=older.id;
  store.entries.set(key,{id:key,state:'running',input:{settings:{model:'mattersim'}},shared:{},notSaved:true});
  const cold=createQueue({store,executor:async i=>makeRun(i)});await cold.restore();
  const [latest,old]=cold.jobs;
  assert.equal(latest.id,job.id);assert.equal(old.id,key);
  assert.equal(old.input,undefined);assert.equal(old.shared,undefined);assert.equal(old.notSaved,undefined);
  const retried=await cold.resume(old);
  await until(()=>retried.state==='done');
  assert.equal(retried.model,'nep89');assert.equal(retried.mode,'single');
});
