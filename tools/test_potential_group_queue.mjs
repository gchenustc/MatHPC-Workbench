import {test} from 'node:test';
import assert from 'node:assert/strict';
import {comparisonArchive,openResultOrComparison} from '../web/structure/potential-comparison-output.mjs';
import {createQueue} from '../web/structure/potential-queue.mjs';
import {checkFrame} from '../web/structure/potential-check.mjs';
import {potentials} from '../web/structure/energy-calculator.mjs';

const frame=checkFrame('nep89');
const settings={mode:'single',model:'nep89',minPercent:90,maxPercent:110,steps:3,externalGPa:0};
const clone=x=>structuredClone(x);
const models=['nep89','mattersim'];
function makeRun(input){
  const id=input.settings.model,m=potentials[id],f=input.frame,n=f.atoms.length,[a,b,c]=f.cell;
  const volume=Math.abs(a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]));
  const result={frame:clone(f),modelId:id,model:m.name,modelTag:m.tag,modelVersion:m.version,modelDigest:m.digest,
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
async function until(fn){for(let i=0;i<150;i++){if(fn())return;await new Promise(r=>setTimeout(r,1));}assert.fail('condition timed out');}
const storage=()=>{
  const entries=new Map(),payload=new Map();
  return {entries,payload,async list(){return [...entries.values()].map(clone);},async read(id){return payload.get(id);},
    async put(entry,body){entries.set(entry.id,clone(entry));payload.set(entry.id,clone(body));},
    async drop(id){entries.delete(id);payload.delete(id);}};
};
const enqueueGroup=(q,source=frame)=>q.enqueueGroup({frame:source,
  settings:models.map(model=>({...settings,model})),keep:true,composition:'Si2'});
const assertGroup=jobs=>{
  assert.equal(jobs.length,2);assert.equal(jobs[0].group.id,jobs[1].group.id);
  assert.deepEqual(jobs.map(j=>j.group.index),[0,1]);return jobs[0].group.id;
};

test('group members are FIFO, clone the initial frame, and cancelling one leaves its sibling runnable',async()=>{
  const {executor,calls}=controlledExecutor(),q=createQueue({executor,store:null});
  const source=clone(frame),jobs=enqueueGroup(q,source),groupId=assertGroup(jobs);
  source.atoms[0].position[0]=99;
  assert.notEqual(jobs[0].input.frame.atoms[0].position[0],99);
  const later=q.enqueue({frame,settings,keep:false,composition:'Si2'});
  await until(()=>calls.length===1&&jobs[0].state==='running');
  assert.equal(calls[0].input,jobs[0].input);
  q.cancel(jobs[1]);assert.equal(jobs[1].state,'cancelled');
  calls[0].resolve();await until(()=>jobs[0].state==='done'&&calls.length===2);
  assert.equal(calls[1].input,later.input,'later work must remain behind the surviving group member');
  calls[1].resolve();await until(()=>later.state==='done');
  assert.equal(jobs[0].group.id,groupId);assert.equal(jobs[0].state,'done');
});

test('invalid or over-capacity groups are rejected atomically',()=>{
  const q=createQueue({store:null,executor:async input=>makeRun(input)});
  const valid=()=>enqueueGroup(q);
  assert.throws(()=>q.enqueueGroup({frame,settings:[{...settings,model:'nep89'}, {...settings,model:'mattersim',mode:'nvt'}]}));
  assert.throws(()=>q.enqueueGroup({frame,settings:[{...settings,model:'nep89'}, {...settings,model:'nep89'}]}));
  assert.throws(()=>q.enqueueGroup({frame,settings:[{...settings,model:'nep89'}, {...settings,model:'not-a-model'}]}));
  assert.equal(q.jobs.length,0);
  for(let i=0;i<15;i++)q.enqueue({frame,settings,keep:false,composition:'Si2'});
  const before=q.jobs.length;
  assert.throws(valid,/16/);
  assert.equal(q.jobs.length,before,'a rejected group must not partially enter the queue');
});

test('restoring persisted group tasks preserves their group identity, indices, and readable packets',async()=>{
  const store=storage(),q=createQueue({store,executor:async input=>makeRun(input)});
  const jobs=enqueueGroup(q),groupId=assertGroup(jobs);
  await until(()=>jobs.every(j=>j.state==='done'));
  const reopened=createQueue({store,executor:async input=>makeRun(input)});await reopened.restore();
  const restored=jobs.map(j=>reopened.jobs.find(r=>r.id===j.id));
  assert.equal(restored[0].group.id,groupId);assert.equal(restored[1].group.id,groupId);
  assert.deepEqual(restored.map(j=>j.group.index),[0,1]);
  for(const j of restored)assert.equal((await reopened.packet(j)).id,j.id);
});

test('resuming a cancelled group member keeps its group slot without duplicating members',async()=>{
  const store=storage(),{executor,calls}=controlledExecutor(),q=createQueue({store,executor});
  const jobs=enqueueGroup(q),groupId=assertGroup(jobs);
  await until(()=>calls.length===1&&jobs[0].state==='running');
  q.cancel(jobs[1]);calls[0].resolve();await until(()=>jobs[0].state==='done'&&jobs[1].state==='cancelled');
  const resumed=await q.resume(jobs[1]);
  assert.equal(resumed.group.id,groupId);assert.equal(resumed.group.index,1);
  assert.equal(q.jobs.filter(j=>j.group?.id===groupId).length,2,'resume must reuse the existing group member');
});

test('incorrect starts, masks, group members and later structures stop before a cancelled slot can restart',async()=>{
  const source=clone(frame),second=clone(frame);
  source.atoms[0].movable=[true,false,true];second.atoms[0].position[1]+=.2;
  const parents=[{id:'source-001',index:0}];
  const store=storage(),{executor,calls}=controlledExecutor(),q=createQueue({store,executor});
  const [one,two]=q.enqueueGroup({frame:source,settings:models.map(model=>({...settings,model,parents,mode:'batch'})),
    extra:{frames:[source,second],output:{level:'custom',forces:true}},keep:true});
  q.cancel(one);q.cancel(two);await two.writing;
  const desired=clone(two.input);
  for(const change of [
    i=>i.settings.steps++,i=>i.parents[0].index++,i=>i.frame.atoms[0].position[1]+=.1,
    i=>i.frame.atoms[0].movable[0]=false,i=>i.frames[0].cell[0][0]+=.1,i=>i.frames[1].atoms[0].position[1]+=.1,
    i=>i.frames.reverse(),i=>i.frames.pop(),i=>delete i.frames,i=>i.initial=second,
    i=>i.settings.payload={frames:[source,source]},i=>i.output.forces=false
  ]){
    two.input=clone(desired);change(two.input);
    await assert.rejects(q.resume(two),e=>/共同输入/.test(e.message)&&/shared input/i.test(e.english));
    assert.equal(two.state,'cancelled');assert.equal(calls.length,0);
    assert.deepEqual(store.payload.get(two.id).input,desired,'rejected edits may not replace the original journal');
  }
  two.input=desired;
  const version=two.group.models[1].version;
  two.group.models[1].version+='x';
  await assert.rejects(q.resume(two),/版本/);
  two.group.models[1].version=version;
  assert.equal(await q.resume(two),two);
  await until(()=>calls.length===1);calls[0].resolve();await until(()=>two.state==='done');
  assert.equal(one.state,'cancelled');
  assert.deepEqual(two.packet.settings.parents,parents);
});

test('journal retry validates the stored copy and shared source before computing and keeps the completed sibling',async()=>{
  const store=storage(),q=createQueue({store,executor:async i=>makeRun(i)});
  const [one,two]=enqueueGroup(q);
  q.cancel(two);
  await until(()=>one.state==='done');await two.writing;
  store.entries.get(two.id).state='running';
  const before=clone(store.payload.get(two.id)),{executor,calls}=controlledExecutor(),next=createQueue({store,executor});
  await next.restore();
  const retry=next.jobs.find(j=>j.id===two.id);
  for(const change of [
    x=>x.input.settings.externalGPa=4,
    x=>x.input.frame.atoms[0].position[0]+=.1,
    x=>x.input.settings.steps=x.shared.settings.steps=70
  ]){
    const bad=clone(before);change(bad);store.payload.set(two.id,bad);
    await assert.rejects(next.resume(retry),/共同输入/);
    assert.equal(retry.state,'interrupted');assert.equal(calls.length,0);
    const batch=await next.comparison(one.group.id);
    assert.equal(batch.entries[0].packet.id,one.id);
    assert.equal(batch.entries[1].state,'interrupted');
  }
  store.payload.set(two.id,before);
  await next.resume(retry);await until(()=>calls.length===1);calls[0].resolve();
  await until(()=>retry.state==='done');
  assert.deepEqual((await next.comparison(one.group.id)).entries.map(e=>e.packet.id),[one.id,two.id]);
});

test('a result with a different group input link stays out of the comparison without hiding its sibling',async()=>{
  const q=createQueue({store:storage(),executor:async i=>makeRun(i)});
  const [one,two]=enqueueGroup(q);
  await until(()=>one.state==='done'&&two.state==='done');
  two.packet.settings.comparison.inputDigest='e'.repeat(64);
  const {entries}=await q.comparison(one.group.id);
  assert.equal(entries[0].packet.id,one.id);
  assert.equal(entries[1].state,'unreadable');
  assert.equal(entries[1].error.code,'comparisonInput');
  assert.equal(entries[1].packet,undefined);
  assert.equal(two.state,'done');
});

test('a wrong first structure is rejected atomically even if the returned record could use the expected initial geometry',()=>{
  const q=createQueue({executor:async input=>makeRun(input)});
  const shifted=clone(frame);shifted.atoms[0].position[2]+=.1;
  assert.throws(()=>q.enqueueGroup({frame:shifted,settings:models.map(model=>({...settings,model})),
    extra:{frames:[frame],initial:frame}}),/共同输入/);
  assert.equal(q.jobs.length,0);
});

test('restored comparison survives one missing local body in either slot and exports only verified results',async()=>{
  for(const slot of [0,1]){
    const store=storage(),q=createQueue({store,executor:async input=>makeRun(input)});
    const list=enqueueGroup(q);await until(()=>list.every(j=>j.state==='done'));
    const missing=list[slot],good=list[1-slot];
    store.payload.delete(missing.id);
    const restored=createQueue({store});await restored.restore();
    const group=await restored.comparison(good.group.id);
    assert.equal(group.entries[slot].state,'unreadable');
    assert.equal(group.entries[slot].packet,undefined);
    assert.equal(group.entries[1-slot].packet.id,good.id);
    const reopened=await openResultOrComparison(await comparisonArchive(group));
    assert.equal(reopened.entries[slot].state,'unreadable');
    assert.equal(reopened.entries[1-slot].packet.id,good.id);
    store.payload.delete(good.id);
    await assert.rejects(restored.comparison(good.group.id),e=>e.code==='comparisonMissing'&&!!e.english);
  }
});

test('the first damaged shared copy cannot hide a verifiable sibling or substitute different input',async()=>{
  const store=storage(),q=createQueue({store,executor:async input=>makeRun(input)});
  const [a,b]=enqueueGroup(q);await until(()=>a.state==='done'&&b.state==='done');
  const first=store.payload.get(a.id),second=store.payload.get(b.id);
  first.shared.frames[0].atoms[0].position[0]+=.1;
  first.blob=new Blob(['damaged']);
  const restored=createQueue({store});await restored.restore();
  const batch=await restored.comparison(b.group.id);
  assert.deepEqual(batch.shared,second.shared);
  assert.deepEqual(batch.entries.map(x=>x.state),['unreadable','done']);
  assert.equal(batch.entries[1].packet.id,b.id);
  const read=store.read;
  store.read=async id=>{if(id===a.id)throw Error('local read failed');return read(id);};
  const recovered=await restored.comparison(b.group.id);
  assert.deepEqual(recovered.entries.map(x=>x.state),['unreadable','done']);
  assert.deepEqual(recovered.shared,second.shared);
});

test('a comparison changing while stored packets load cannot expose a removed member',async()=>{
  const store=storage(),q=createQueue({store,executor:async input=>makeRun(input)});
  const [a,b]=enqueueGroup(q);
  await until(()=>a.state==='done'&&b.state==='done');
  const reopened=createQueue({store});
  await reopened.restore();
  const read=store.read,gate=Promise.withResolvers(),seen=Promise.withResolvers();
  store.read=async id=>{
    const body=await read(id);
    if(id===a.id){seen.resolve();await gate.promise;}
    return body;
  };
  const reading=reopened.comparison(a.group.id);
  await seen.promise;
  await reopened.drop(reopened.jobs.find(j=>j.id===b.id));
  gate.resolve();
  await assert.rejects(reading,e=>e.code==='comparisonChanged');
  const fresh=await reopened.comparison(a.group.id);
  assert.deepEqual(fresh.entries.map(e=>e.state),['done','removed']);
});
