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

test('decimal sampling gaps at a shifted clock origin are not breaks; true gaps still split',async()=>{
  const read=(times,i)=>frame([0,i<2?3:1],1001+i,times[i]);
  const settings={...opts,end:3,clock:'source',ids:['1','2'],kind:'distance',near:1.25,far:1.55,dwell:.1,maxGap:.1};
  const times=[100.1,100.2,100.3,100.4];
  for(const options of [settings,{...settings,clock:'step',dt:.1}]) {
    const result=await trajectoryEvents(i=>read(times,i),options);
    assert.deepEqual(result.rows.map(r=>r.segment),[1,1,1,1]);
    assert.deepEqual(result.events.map(e=>[e.start.index,e.confirmed.index]),[[2,3]]);
  }
  const gap=await trajectoryEvents(i=>read([100.1,100.2,100.30000000001,100.4],i),settings);
  assert.deepEqual(gap.rows.map(r=>r.segment),[1,1,2,2]);
  assert.equal(gap.events.length,0);
});

test('elapsed pairing preserves decimal times and step durations without rounding mismatches into place',async()=>{
  const cp=times=>{
    const xyz=parseStructure(times.map((t,i)=>'1\ni = '+(i+1001)+', time = '+t+', E = -1\nHe '+i+' 0 0\n').join(''),'xyz');
    return times.map((_,i)=>xyz.getFrame(i));
  };
  const a=cp([100.1,100.2,100.3,100.4]),b=cp([0,.1,.2,.3]);
  const reference=await run(b,{elapsed:true});
  for(const options of [{elapsed:true},{clock:'step',dt:.1,elapsed:true}]) {
    const result=exactTimePairs(await run(a,options),reference);
    assert.deepEqual(result.pairs.map(p=>[p.a.index,p.b.index]),[[0,0],[1,1],[2,2],[3,3]]);
    assert.doesNotMatch(physicalTimeDat(result),/unmatched/);
  }
  const offset=await run(cp([100.1,100.20000000001,100.3,100.4]),{elapsed:true});
  assert.deepEqual(exactTimePairs(offset,reference).pairs.map(p=>p.a.index),[0,2,3]);
  assert.equal(exactTimePairs(await run(a),await run(b)).pairs.length,0);
});

test('real dump and XYZ parsers: shifted clocks match source coordinates, not step or ordinal, and refuse restarts',async()=>{
  const dump=(times)=>parseStructure(times.map((t,i)=>(!i?'ITEM: UNITS\nmetal\n':'')+
    'ITEM: TIME\n'+t+'\nITEM: TIMESTEP\n'+(100*(i+1))+'\nITEM: NUMBER OF ATOMS\n1\nITEM: BOX BOUNDS pp pp pp\n0 100\n0 100\n0 100\n'+
    'ITEM: ATOMS id element x y z\n1 He '+(i+1)+' 0 0\n').join(''),'lammps-dump');
  const x=dump([.25,.50,.75,1]),y=dump([.50,.75,1]);
  const z=parseStructure([500,750,1000].map((t,i)=>'1\ni = '+(100*(i+1))+', time = '+t+', E = -1\nHe '+(i+1)+' 0 0\n').join(''),'xyz');
  const a=await run([0,1,2,3].map(i=>x.getFrame(i)));
  for(const b of [y,z]) {
    const result=exactTimePairs(a,await run([0,1,2].map(i=>b.getFrame(i))));
    const dat=physicalTimeDat(result).trim().split('\n').slice(2).map(row=>row.split('\t'));
    assert.equal(dat.length,4);
    assert.equal(dat[0][9],'unmatched');assert.equal(dat[0][5],'');
    assert.deepEqual(dat.slice(1).map(row=>[Number(row[2]),Number(row[6]),Number(row[4]),
      x.getFrame(row[1]-1).atoms[0].position[0],b.getFrame(row[5]-1).atoms[0].position[0]]),
      [[200,100,500,2,1],[300,200,750,3,2],[400,300,1000,4,3]]);
  }
  await assert.rejects(run([0,1,2,0,1,2].map(i=>y.getFrame(i))),/断点/);
});
