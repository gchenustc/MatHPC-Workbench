import test from 'node:test';
import assert from 'node:assert/strict';
import {trajectoryEvents,trajectoryEventDat,eventLabel} from '../web/structure/trajectory-events.mjs';
import {observedTimeline,exactTimePairs,physicalTimeDat} from '../web/structure/trajectory-alignment.mjs';
import {parseStructure} from '../web/structure/index.mjs';

// Synthetic hand checks only. Positions are abstract inert points in Å,
// not a simulation, chemical threshold or an assignment of bonding.
const frame=(xs,step,time)=>({step,time,explicitIds:true,units:'angstrom',
  atoms:xs.map((x,i)=>({id:i+1,element:'He',position:[x,0,0]}))});
const opts={start:0,end:5,clock:'frame',kind:'clusters',ids:['1','2','3','4'],minimum:2,cutoff:1,dwell:1};
const paired=[0,1,3,6],replaced=[0,2,3,6],solo=[0,2,4,6];

test('selected cluster membership: appear, replace at equal size, disappear, no bonds',async()=>{
  const rows=[solo,solo,paired,paired,replaced,replaced,solo,solo].map((xs,i)=>frame(xs,i,i));
  rows[3].atoms.reverse();
  const result=await trajectoryEvents(i=>rows[i],{...opts,end:7});
  assert.deepEqual(result.rows.map(r=>r.value),[1,1,2,2,2,2,1,1]);
  assert.deepEqual(result.events.map(e=>[e.start.index,e.confirmed.index,e.detail]),
    [[2,3,'+[1,2]'],[4,5,'−[1,2] +[2,3]'],[6,7,'−[2,3]']]);
  const dat=trajectoryEventDat(result);
  assert.match(dat,/min_atoms=2/);assert.match(dat,/Cluster membership changed/);
  assert.doesNotMatch(dat,/成键|断键/);
  const larger=await trajectoryEvents(i=>rows[i],{...opts,end:7,minimum:3});
  assert.equal(larger.events.length,0);
});

test('periodic connectivity counts an ID once; dwell and gap split stop transient changes',async()=>{
  const read=i=>({...frame(i<2?solo:[0,2,4,9.5],i,i<2?i:i+7),cell:[[10,0,0],[0,10,0],[0,0,10]],pbc:[true,true,true]});
  const opt={...opts,periodic:true,clock:'source'};
  const result=await trajectoryEvents(read,opt);
  assert.deepEqual(result.events.map(e=>e.detail),['+[1,4]']);
  assert.equal((await trajectoryEvents(read,{...opt,maxGap:2})).events.length,0);
  assert.equal((await trajectoryEvents(read,{...opt,periodic:false})).events.length,0);
  await assert.rejects(trajectoryEvents(read,{...opt,minimum:10}),/2–256/);
  await assert.rejects(trajectoryEvents(read,{...opts,ids:Array.from({length:256},(_,i)=>String(i+1)),end:500}),/500/);
});

test('coordination includes zero as a stable state; contact labels are geometric',async()=>{
  const read=i=>frame([0,[2,2,1,1,2,2][i]],i,i);
  const c=await trajectoryEvents(read,{...opts,ids:['1'],kind:'coordination'});
  assert.deepEqual(c.events.map(e=>e.detail),['0 → 1','1 → 0']);
  const d=await trajectoryEvents(read,{...opts,ids:['1','2'],kind:'distance',near:1,far:2});
  assert.deepEqual(d.events.map(item=>eventLabel(item,(zh)=>zh)),['进入接触','退出接触']);
  assert.match(trajectoryEventDat(d),/Contact entered/);
});

test('distance jumps: the displacement must persist, not the derivative; no jump across reset',async()=>{
  const read=i=>frame([0,[2,3,2,2,4,4][i]],i,i*0.5);
  const options={...opts,ids:['1','2'],kind:'jump',jump:1,clock:'source',dwell:0.5};
  const d=await trajectoryEvents(read,options);
  assert.deepEqual(d.events.map(e=>[e.start.index,e.confirmed.index,e.detail]),[[4,5,'2 Å']]);
  const split=await trajectoryEvents(read,options,{segments:[{start:4,end:5}]});
  assert.equal(split.events.length,0);
  await assert.rejects(trajectoryEvents(read,{...options,jump:NaN}),/突变/);
});

const run=(frames,options={})=>observedTimeline({side:'A',count:frames.length,read:i=>frames[i],...options});
test('unaligned origins, missing clocks, different rates and lengths stay separate; no interpolation',async()=>{
  const a=await run([10,10.5,undefined,11.5,12].map((time,i)=>({step:100+i,time})));
  const b=await run([20,22,23,25].map(step=>({step})),{clock:'step',dt:.5});
  const r=exactTimePairs(a,b);
  assert.deepEqual(r.pairs.map(p=>[p.a.index,p.b.index]),[[0,0],[3,2]]);
  assert.equal(a.observed,4);
  assert.equal(physicalTimeDat(r).match(/unmatched/g).length,5);
  assert.match(physicalTimeDat(r),/A\t3\t102\t\t\t/);
  const c=await run([{time:0},{time:.3}]);
  const d=await run([{step:0},{step:3}],{clock:'step',dt:.1});
  assert.equal(exactTimePairs(c,d).pairs.length,2);
  assert.equal(exactTimePairs(c,await run([{time:.30000001}])).pairs.length,0);
});

test('real parser clocks: CP2K-format fs and LAMMPS metal ps to fs, not frame or raw steps',async()=>{
  const a=parseStructure([0,1,2].map(i=>'1\ni = '+(i*4)+', time = '+i+', E = -1\nHe 0 0 0\n').join(''),'xyz');
  const b=parseStructure([0,.002].map((t,i)=>(!i?'ITEM: UNITS\nmetal\n':'')+
    'ITEM: TIME\n'+t+'\nITEM: TIMESTEP\n'+(i*3)+'\nITEM: NUMBER OF ATOMS\n1\nITEM: BOX BOUNDS pp pp pp\n0 10\n0 10\n0 10\n'+
    'ITEM: ATOMS id element x y z\n1 He 0 0 0\n').join(''),'lammps-dump');
  const pairs=exactTimePairs(await run([0,1,2].map(i=>a.getFrame(i))),await run([0,1].map(i=>b.getFrame(i))));
  assert.deepEqual(pairs.pairs.map(({a,b})=>[a.step,b.step,a.fs,b.fs]),[[0,0,0,0],[8,3,2,2]]);
});

test('reject missing conversion, unsupported clock, resets, excess reads; cancel unresponsive reader',async()=>{
  await assert.rejects(run([{step:1}],{clock:'step'}),/fs\/step/);
  await assert.rejects(run([{step:1}]),/物理时间/);
  await assert.rejects(run([{lammps:true,sourceUnits:'lj',time:1}]),/物理时间/);
  await assert.rejects(run([{time:3},{time:4},{time:2}]),/断点/);
  await assert.rejects(run([{time:3},{time:4}],{segments:[{start:1,end:1}]}),/断点/);
  await assert.rejects(run([{step:1},{time:4}],{elapsed:true}),/首帧/);
  const elapsed=await run([{time:3},{time:4}],{elapsed:true});
  assert.deepEqual(elapsed.rows.map(r=>r.fs),[0,1]);
  await assert.rejects(run([],{count:8193}),/8192/);
  const c=new AbortController();
  const pending=observedTimeline({read:()=>new Promise(()=>{}),count:2,signal:c.signal});
  c.abort();await assert.rejects(pending,{name:'AbortError'});
});
