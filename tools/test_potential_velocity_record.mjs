import test from 'node:test';
import assert from 'node:assert/strict';
import {createQueue} from '../web/structure/potential-queue.mjs';
import {runPotentialTask} from '../web/structure/potential-engine.mjs';
import {checkFrame} from '../web/structure/potential-check.mjs';
import {velocityStart,velocityStats,velocityStartLabel} from '../web/structure/potential-start-view.mjs';
import {outputFiles} from '../web/structure/potential-output.mjs';
import {frameParent} from '../web/structure/potential-workflow.mjs';
import {readTask} from '../web/structure/potential-tasks.mjs';
import {dynamicsSections} from '../web/structure/potential-md-study.mjs';
import {openResult,resultArchive,resultFiles,resultFromRun,resultInputFrame} from '../web/structure/potential-results.mjs';

const md={model:'nep89',task:'md',ensemble:'nve',steps:4,dt:0.5,seed:813,temperature:300,
  start:'velocities',removeDrift:true};
function moving(){
  const f=checkFrame('nep89');
  f.velocityUnit='angstrom/fs';
  f.title='private-source.xyz';
  f.atoms.forEach((a,i)=>{a.velocity=[(i+1)*0.001,-0.002,0.003];});
  return f;
}
async function queued(frame,opts=md){
  const q=createQueue({executor:i=>runPotentialTask(i.frame,i.settings)});
  const j=q.enqueue({frame,settings:readTask(opts,frame)});
  await new Promise(resolve=>q.subscribe(()=>{if(['done','failed','cancelled'].includes(j.state))resolve();}));
  assert.equal(j.state,'done',j.error?.stack);
  return j.packet;
}
const rowsOf=frame=>frame.atoms.map((a,i)=>[i+1,...a.velocity]);
test('queued velocity-start MD keeps input and step 0 separately after drift removal',async()=>{
  const f=moving(),before=rowsOf(f);
  const packet=await queued(f);
  const p=await openResult(await resultArchive(packet));
  assert.deepEqual(p,packet);
  assert.deepEqual(rowsOf(f),before);
  assert.equal(p.rows[0].timeFs,0);
  assert.notDeepEqual(rowsOf(p.rows[0].frame),before);
  assert.equal(p.settings.start,'velocities');
  assert.deepEqual(p.tables.input_velocities?.rows,before);
});

test('normalization keeps precision and 19-digit labels without copying input metadata',async()=>{
  const f=moving();
  f.atoms[0].id='1000000000000000001';f.atoms[1].id='1000000000000000002';
  f.atoms[0].velocity[0]=0.00123456789012345;
  const settings=readTask(md,f);
  const run=await runPotentialTask(f,settings);
  const p=resultFromRun(run,f);
  const bytes=await resultFiles(p);
  const files=Object.fromEntries(bytes.map(x=>[x.name,new TextDecoder().decode(x.bytes)]));
  assert.doesNotMatch(JSON.stringify(files),/private-source|payload/);
  assert.match(files['properties/input_velocities.dat'],/^# site\tvx_A_fs\tvy_A_fs\tvz_A_fs\n1\t0.00123456789012345\t/);
  assert.equal(p.initial.atoms[0].velocity,undefined);
  const raw=resultInputFrame(p);
  assert.equal(raw.velocityUnit,'angstrom/fs');
  assert.deepEqual(raw.atoms.map(x=>x.id),f.atoms.map(x=>x.id));
  assert.deepEqual(rowsOf(raw),rowsOf(f));
  raw.atoms[0].position[0]=42;
  raw.atoms[0].velocity[0]=42;
  assert.equal(p.initial.atoms[0].position[0],f.atoms[0].position[0]);
  assert.deepEqual(rowsOf(resultInputFrame(p)),rowsOf(f));
  const ps=structuredClone(f);
  ps.velocityUnit='angstrom/ps';
  ps.atoms.forEach(a=>{a.velocity=a.velocity.map(v=>v*1000);});
  const fromPs=resultInputFrame(resultFromRun(run,ps));
  assert.ok(fromPs.atoms.every((a,i)=>a.velocity.every((v,k)=>Math.abs(v-f.atoms[i].velocity[k])<1e-17)));
});
test('v1 without an input velocity table remains readable with no invented raw frame',async()=>{
  const p=await queued(moving());
  delete p.tables.input_velocities;
  const back=await openResult(await resultArchive(p));
  assert.deepEqual(back,p);
  assert.equal(resultInputFrame(back),null);
  assert.equal(back.settings.start,'velocities');
  assert.ok(back.rows[0].frame.atoms.every(a=>a.velocity.length===3));
});
test('fresh thermal, static and explicit resume paths omit unused source velocities',async()=>{
  const f=moving();
  for(const opts of [{...md,start:'fresh'},{task:'single',model:'nep89'}]){
    const p=await queued(f,opts);
    assert.equal(resultInputFrame(p),null);
    assert.equal(p.tables.input_velocities,undefined);
  }
  const p=await queued(f,{...md,task:'ensembleRun',saveEvery:1,equilibration:0});
  assert.deepEqual(rowsOf(resultInputFrame(p)),rowsOf(f));
  assert.notDeepEqual(rowsOf(p.rows[0].frame),rowsOf(f));
  const last=p.rows.at(-1);
  const settings=readTask({task:'ensembleRun',model:'nep89',start:'resume',steps:2,saveEvery:1},last.frame,{packet:p});
  const resumed=await runPotentialTask(last.frame,settings);
  const back=await openResult(await resultArchive(resultFromRun(resumed,last.frame)));
  assert.equal(resultInputFrame(back),null);
  assert.equal(velocityStart(back)?.source,'resume');
  assert.equal(back.rows[0].step,last.step);
  assert.deepEqual(rowsOf(back.rows[0].frame),rowsOf(last.frame));
});
test('restart labels and exact continuation require a complete, coherent ensemble clock',async()=>{
  const f=moving();
  const first=await queued(f,{...md,task:'ensembleRun',steps:4,saveEvery:3,equilibration:0,dt:.3});
  const options={task:'ensembleRun',model:md.model,start:'resume',steps:8,saveEvery:4};
  const restart=p=>readTask(options,p.rows.at(-1).frame,{packet:p});
  const last=first.rows.at(-1).frame;
  const p=await openResult(await resultArchive(resultFromRun(await runPotentialTask(last,restart(first)),last)));
  assert.deepEqual(p.rows.map(r=>r.step),[4,8,12]);
  assert.equal(velocityStart(p).source,'resume');
  assert.equal(restart(p).payload.checkpoint.step,12);
  for(const change of [
    p=>delete p.settings.checkpoint,p=>p.settings.steps--,p=>p.settings.checkpoint.step--,
    p=>p.settings.checkpoint.version++,p=>p.settings.checkpoint.checksum='',
    p=>p.rows[0].step++,p=>p.rows[0].timeFs+=.1,p=>p.rows[1].timeFs+=.1,p=>p.rows.pop(),
    p=>p.tables.ensemble_trace.rows[1][1]++,p=>p.tables.ensemble_trace.rows.pop()
  ]){
    const copy=structuredClone(p);change(copy);
    assert.equal(velocityStart(copy),null,String(change));
    assert.throws(()=>restart(copy),/断点/,String(change));
  }
  const invalid=structuredClone(p);
  invalid.rows[0].timeFs+=.1;
  const offline=structuredClone(p);
  offline.settings.checkpoint.step--;
  assert.equal(velocityStart(await openResult(await resultArchive(offline))),null);
  // The user may still intentionally start an independent run using only
  // the final geometry and velocities of a result with an inconsistent clock.
  const previous=readTask({...options,start:'previous'},last,{packet:invalid});
  assert.deepEqual(rowsOf(previous.payload.frame),rowsOf(p.rows.at(-1).frame));
  const ordinary=await queued(f);
  ordinary.settings.start='resume';
  assert.equal(velocityStart(ordinary),null);
});
test('recorded starts distinguish thermal sampling, rest and imports without inferring from zero vectors',async()=>{
  const f=moving(),thermal=await queued(f,{...md,start:'fresh'});
  const cold={...md,start:'fresh',temperature:0};
  for(const settings of [cold,{...cold,task:'ensembleRun',initialK:0,saveEvery:1,equilibration:0},
      {...cold,task:'protocol',stages:[{ensemble:'nve',temperature:0,steps:2},{ensemble:'nve',steps:2}]}]){
    const packet=await queued(f,settings);
    assert.equal(velocityStart(packet)?.source,'rest',JSON.stringify(packet.settings));
    assert.equal(velocityStats(velocityStart(packet).row.frame).peak,0);
  }
  assert.equal(velocityStart(thermal).source,'fresh');
  assert.equal(velocityStartLabel((_,en)=>en,'rest'),'Velocities · at rest');
  assert.equal(velocityStartLabel(zh=>zh,'fresh'),'初速 · 温度采样');
  const zero=moving();
  zero.atoms.forEach(a=>{a.velocity=[0,0,0];});
  assert.equal(velocityStart(await queued(zero,{...md,temperature:0})).source,'velocities');
  delete thermal.settings.temperature;
  assert.equal(velocityStart(thermal).source,'recorded');
  thermal.segments[0].start=1;
  assert.equal(velocityStart(thermal),null);
  assert.equal(velocityStart(thermal,8),null);
  assert.equal(velocityStart(await queued(f,{model:md.model,task:'single'})),null);
});
test('a 0 K draw starts at rest even with a nonzero bath, independently of the final setpoint',async()=>{
  const f=moving();
  const cold={...md,ensemble:'nvt',start:'fresh',initialK:0};
  for(const settings of [cold,{...cold,endTemperature:400},{...cold,task:'ramp',endTemperature:400},
    {...cold,task:'load',startPressure:0,endPressure:1,barostatInterval:2},
    {...cold,task:'protocol',stages:[{ensemble:'nvt',temperature:300,endTemperature:300,steps:2},{ensemble:'nve',steps:2}]}]){
    const p=await openResult(await resultArchive(await queued(f,settings)));
    assert.equal(p.settings.initialK,0);
    assert.equal(p.rows[0].temperature,0);
    assert.equal(velocityStats(p.rows[0].frame).peak,0);
    assert.equal(velocityStart(p).source,'rest',p.settings.mode);
    p.rows[0].frame.atoms[0].velocity[0]=.01;
    assert.equal(velocityStart(p).source,'recorded');
  }
  assert.equal(velocityStart(await queued(f,{...cold,initialK:25})).source,'fresh');
  assert.equal(velocityStart(await queued(f,{...cold,start:'velocities'})).source,'velocities');
});
test('input links require the recorded initial state and velocity statistics refer to the chosen snapshot',async()=>{
  const p=await queued(moving()),raw=resultInputFrame(p),step0=velocityStart(p);
  assert.equal(step0.source,'velocities');assert.equal(step0.first,0);
  assert.equal(velocityStats(raw).site,1);
  assert.ok(velocityStats(raw).center>.003);
  assert.ok(velocityStats(step0.row.frame).center<1e-17);
  assert.equal(frameParent(p,0,'input').scope,'input');
  assert.throws(()=>frameParent(p,1,'input'));
  delete p.tables.input_velocities;
  assert.throws(()=>frameParent(p,0,'input'));
  assert.equal(velocityStart(p).source,'velocities');
});
test('inconsistent input rows, site order and task metadata cannot be re-sealed as valid results',async()=>{
  const p=await queued(moving());
  for(const change of [
    t=>t.rows.pop(),t=>t.rows.reverse(),t=>t.rows[1][0]=1,t=>t.rows[0][3]=null,t=>t.rows[0][1]=11,
    t=>t.columns[1]='vx_A_ps',(_,p)=>p.settings.start='fresh',(_,p)=>p.rows[0].timeFs=.001,
    (_,p)=>p.initial.atoms.reverse(),(_,p)=>p.initial.atoms[0].position[1]+=.1
  ]){
    const copy=structuredClone(p);
    change(copy.tables.input_velocities,copy);
    await assert.rejects(resultFiles(copy),/不完整|不一致/);
  }
});

test('filtered outputs keep raw site velocities only when both velocity and the initial frame are selected',async()=>{
  const p=await queued(moving());
  const raw='analysis-input_velocities.dat';
  const names=(o={},selection)=>outputFiles(p,{level:'custom',...o},selection).map(f=>f.name);
  assert.ok(names().includes(raw));
  assert.ok(names({scope:'current'},{current:0}).includes(raw));
  assert.ok(names({scope:'ends'}).includes(raw));
  assert.ok(!names({scope:'current'},{current:1}).includes(raw));
  for(const o of [{velocity:false},{properties:false},{scope:'final'},{scope:'range',first:2}])
    assert.ok(!names(o,{columns:{input_velocities:[]}}).includes(raw));
  assert.ok(!names({},{properties:[]}).includes(raw));
  assert.ok(resultInputFrame(p));
});
test('RATTLE target retains both original sites and adjusted positions without changing cell or identity',async()=>{
  const f=moving();f.atoms[1].velocity=f.atoms[0].velocity.slice();
  const p=await queued(f,{...md,dt:.2,rules:[{kind:'distance',mode:'target',ids:[1,2],target:1.75}]});
  const packet=await openResult(await resultArchive(p)),original=resultInputFrame(packet);
  assert.equal(packet.settings.integrator,'rattle');
  assert.deepEqual(original.atoms.map(a=>a.position),f.atoms.map(a=>a.position));
  assert.notDeepEqual(original.atoms[0].position,packet.rows[0].frame.atoms[0].position);
  assert.deepEqual(rowsOf(original),rowsOf(f));
  for(const change of [p=>p.initial.atoms.reverse(),p=>p.initial.atoms[0].id='808',
      p=>p.rows[0].frame.atoms[1].position[1]+=.001,
      p=>p.rows[0].frame.atoms.forEach(a=>a.position[2]+=.005),
      p=>p.rows[0].frame.atoms[0].element='C',p=>p.rows[0].frame.origin[0]+=.1,
      p=>p.settings.rules[0].target=1.8,p=>p.settings.cellMode='volume',
      p=>p.initial.cell[0][0]+=.13,p=>p.settings.rules[0].mode='spring',p=>delete p.settings.integrator]){
    const copy=structuredClone(packet);change(copy);
    await assert.rejects(resultFiles(copy),/不完整|不一致/);
  }
});
test('RATTLE replays the initial projection for text locks and mixed rules, including starts without a velocity table',async()=>{
  const f={units:'angstrom',velocityUnit:'angstrom/fs',pbc:[true,true,true],cell:[[12,0,0],[0,12,0],[0,0,12]],
    atoms:[[1,1,1],[3.3,1,1],[3.3,3.3,1],[3.3,3.3,3.3]].map((position,i)=>({
      position,element:'Si',id:'100000000000000000'+i,velocity:[0,0,0]}))};
  const tr=(_,en)=>en;
  for(const [ensemble,start,internalLocks,rules] of [
    ['nve','velocities','1 2=2.38',[]],
    ['nvt','fresh','1 2 3=95',[{kind:'distance',ids:[1,2],mode:'target',target:2.38}]],
    ['nvt','velocities','1 2 3 4=87',[]]
  ]){
    const p=await queued(f,{...md,ensemble,start,internalLocks,rules,fixed:'1 xyz',dt:.1,steps:3});
    const q=await openResult(await resultArchive(p)),first=q.rows[0].frame;
    assert.deepEqual(q.initial.atoms.map(a=>a.position),f.atoms.map(a=>a.position));
    assert.deepEqual(first.atoms[0].position,f.atoms[0].position);
    assert.notDeepEqual(first.atoms.map(a=>a.position),f.atoms.map(a=>a.position));
    assert.equal(dynamicsSections(q,q.segments[0],tr)[0].rows.length,3);
    assert.equal(!!resultInputFrame(q),start==='velocities');
    for(const change of [
      p=>{const [a,b]=p.rows[0].frame.atoms;[a.position,b.position]=[b.position,a.position];},
      p=>p.rows[0].frame.atoms[3].position[1]+=.001,p=>p.rows[0].timeFs=.001,
      p=>p.initial.pbc[1]=false,p=>p.settings.locks[0].idx=[0,1,2,3,4],
      p=>p.settings.frozen[0].axes=[0,1,2,3],p=>p.settings.locks=Array(65).fill(p.settings.locks[0])
    ]){
      const copy=structuredClone(q);change(copy);
      assert.throws(()=>dynamicsSections(copy,copy.segments[0],tr),/atom order/);
      await assert.rejects(resultFiles(copy),/不完整|不一致/);
    }
  }
});
test('queue catches stale payloads before registration and keeps source fields outside the journal',async()=>{
  const frame=moving(),s=readTask(md,structuredClone(frame)),q=createQueue({executor:i=>runPotentialTask(i.frame,i.settings)});
  s.payload.frame.atoms[0].velocity[0]+=.05;
  assert.throws(()=>q.enqueue({frame,settings:s}),/初速度/);
  assert.equal(q.jobs.length,0);
  const clean=readTask(md,frame);
  clean.payload.frame.atoms[0].filename='private-extra.inp';
  clean.payload.frame.fileHandle=()=>{};
  const j=q.enqueue({frame,settings:clean});
  assert.doesNotMatch(JSON.stringify(j.input),/private-|filename|fileHandle/);
  assert.deepEqual(rowsOf(j.input.frame),rowsOf(frame));
  await new Promise(resolve=>q.subscribe(()=>{if(['done','failed'].includes(j.state))resolve();}));
  assert.equal(j.state,'done',j.error?.message);
  assert.deepEqual(rowsOf(resultInputFrame(j.packet)),rowsOf(frame));
});

async function legacyImport(opts,group=false,corrupt=false){
  const frame=moving();
  const settings=readTask(opts,frame);
  const q=createQueue({executor:()=>{throw Error('discard');}});
  const original=group?q.enqueueGroup({frame,settings:[settings,readTask({...opts,model:'mattersim'},frame)]})[0]:q.enqueue({frame,settings});
  // The pre-table journal stored a geometry-only input frame and a worker
  // payload with the velocities it was going to use.
  const {id,versions,shared}=original,input=structuredClone(original.input);
  delete input.frame.velocityUnit;
  for(const a of input.frame.atoms)delete a.velocity;
  if(opts.task==='ensembleRun')delete input.settings.payload.frame.velocityUnit;
  if(corrupt)input.settings.payload.frame.atoms[0].position[0]+=.1;
  let calls=0;
  const journal={list:async()=>[{id,group:original.group,state:'running'}],
    read:async()=>({input,versions,shared}),put:async()=>{}};
  const restored=createQueue({store:journal,executor:i=>{calls++;return runPotentialTask(i.frame,i.settings);}});
  await restored.restore();
  const [job]=restored.jobs;
  if(corrupt){
    await assert.rejects(restored.resume(job),/初速度/);
    assert.equal(calls,0);assert.equal(job.state,'interrupted');
    return;
  }
  const retry=await restored.resume(job);
  await new Promise(resolve=>{const done=()=>{if(['done','failed','cancelled'].includes(retry.state))resolve();};
    restored.subscribe(done);done();});
  assert.equal(retry.state,'done',retry.error?.stack);assert.equal(calls,1);
  assert.equal(resultInputFrame(retry.packet),null);
  const expected=await queued(frame,opts);
  assert.deepEqual(rowsOf(retry.packet.rows[0].frame),rowsOf(expected.rows[0].frame));
}
test('interrupted legacy MD restores the prepared velocities without manufacturing raw data or projecting twice',async()=>{
  for(const opts of [md,{...md,task:'ensembleRun',saveEvery:1,equilibration:0}]){
    for(const group of [false,true]){
      await legacyImport(opts,group,true);
      await legacyImport(opts,group);
    }
  }
});
