import test from 'node:test';
import assert from 'node:assert/strict';
import {calculate,potentials} from '../web/structure/energy-calculator.mjs';
import {methodSettings,runStudy} from '../web/structure/potential-research.mjs';
import {diagnose,across} from '../web/structure/potential-replicas.mjs';
import {resultFromRun,resultArchive,openResult} from '../web/structure/potential-results.mjs';

const f={units:'angstrom',pbc:[true,true,true],cell:[[5,0,0],[0,5,0],[0,0,5]],atoms:[
  {element:'Si',id:17,position:[.6,1,1]},{element:'Si',id:4,position:[2.8,1,1]}]};
const read=(v={})=>methodSettings(f,{task:'seedReplicas',model:'nep89',ensemble:'nvt',
  temperature:300,dt:.3,steps:120,equilibration:10,saveEvery:8,...v});
const mock=(frame,{model})=>{
  const x=frame.atoms[1].position[0]-frame.atoms[0].position[0]-2.1;
  return {modelId:model,model:potentials[model].name,modelDigest:potentials[model].digest,
    frame,energy:x*x/2,forces:[[x,0,0],[-x,0,0]],warnings:[]};
};
const simulate=async(s,evaluate=mock,extra={})=>openResult(await resultArchive(resultFromRun(
  await runStudy(f,s,{evaluate,...extra}),f)));
const avg=ys=>ys.reduce((a,b)=>a+b,0)/ys.length;
const near=(a,b,t=1e-10)=>assert.ok(Math.abs(a-b)<=t,a+' != '+b);

test('seed input and production checks reject repeated streams, stale starts, empty samples and oversize result sets',()=>{
  assert.deepEqual(read({seedList:'0，1  4294967295'}).seedList,[0,1,4294967295]);
  for(const seedList of ['','1','0,00','1,,2','4294967296,0','-2,3','1,1.1','1.1,2','1,NaN','1, 2,3,4,5,6,7,8,9',[0,0]]){
    assert.throws(()=>read({seedList}));
  }
  for(const values of [{steps:10},{start:'velocities'},{start:'previous'},{steps:100000,saveEvery:2},
    {ensemble:'nve',initialK:0},{tauFs:.01}])assert.throws(()=>read(values));
});
test('multiple seeds require a positive velocity draw, independent of the thermostat target',async()=>{
  for(const ensemble of ['nve','nph','nvt','npt']){
    const v={ensemble,seedList:[13,31,73],steps:4,saveEvery:1,equilibration:0,temperature:300,thermostat:'nhc',barostatInterval:5};
    assert.throws(()=>read({...v,initialK:0}),e=>/positive initial temperature/.test(e.english));
    const s=read({...v,initialK:100});
    assert.equal(s.initialK??s.temperature,100);
    const evaluate=(f,o)=>({...mock(f,o),stress:[[0,0,0],[0,0,0],[0,0,0]]});
    const result=await simulate(s,evaluate);
    const warm=await simulate(read({...v,initialK:400}),evaluate);
    const seeds=result.segments.map(seg=>result.rows[seg.start]);
    for(const [i,row] of seeds.entries()){
      assert.ok(row.temperature>0);
      near(row.temperature*4,warm.rows[warm.segments[i].start].temperature,1e-8);
    }
    assert.equal(new Set(seeds.map(r=>JSON.stringify(r.frame.atoms.map(a=>a.velocity)))).size,3);
  }
});
test('time correlation checks distinguish short, stationary, constant and correlated signals, screen split and cross-seed shifts',()=>{
  const short=diagnose([9,5,0,6,2]);
  assert.deepEqual([short.early,short.late,short.change,short.effective,short.se,short.status],[7,4,-3,null,null,1]);
  assert.equal(diagnose([2]).early,null);
  assert.equal(diagnose(Array(100).fill(20)).status,2);
  const tail=diagnose(Array.from({length:128},(_,i)=>i));
  assert.equal(tail.status,4);assert.ok(tail.effective<3);
  assert.equal(tail.se,null);assert.equal(tail.split,null);
  const waves=x=>Array.from({length:256},(_,i)=>x+2*(i%2)-1);
  const a=diagnose(waves(1)),b=diagnose(waves(2)),c=diagnose(waves(3));
  assert.equal(a.status,0);near(a.g,1);near(a.effective,256);near(a.se,1/Math.sqrt(255));
  assert.equal(a.split,0);assert.equal(across([a,a,a]).flag,0);
  const biased=diagnose([...waves(1),...waves(1.8)]);
  assert.equal(biased.split,1);
  const r=across([a,b,c]);
  near(r.m,2);near(r.range,2);near(r.spread,1);near(r.se,1/Math.sqrt(3));assert.equal(r.flag,1);
  assert.equal(across([a,b]).se,null);
  assert.equal(across([a,b,tail]).flag,null);
});
test('every production step counts independent of storage, individual seeds reproduce alone and when reordered',async()=>{
  const p=await simulate(read({seedList:'13,31,73'})),q=await simulate(read({seedList:[31,73,13],saveEvery:1}));
  assert.equal(p.segments.length,3);
  assert.ok(!p.tables.replica_volume);
  for(const segment of p.segments){
    const j=segment.segment,id=[13,31,73][j],a=p.rows[segment.start],b=p.rows[segment.start+segment.count-1];
    assert.equal(a.step,0);assert.equal(b.step,120);
    const slice=q.segments[[31,73,13].indexOf(id)];
    const rows=q.rows.slice(slice.start,slice.start+slice.count).filter(r=>r.stage===2);
    const temp=p.tables.replica_temperature.rows[j],energy=p.tables.replica_potential.rows[j];
    assert.deepEqual(temp.slice(0,4),[b.index,j+1,id,110]);
    near(temp[4],avg(rows.map(r=>r.temperature)));
    near(energy[4],avg(rows.map(r=>r.energy/2)));
    assert.deepEqual(temp.slice(4),q.tables.replica_temperature.rows[slice.segment].slice(4));
    const last=p.tables.replica_trace.rows.find(r=>r[0]===b.index);
    assert.equal(last[10],110);near(last[11],temp[4]);near(last[12],energy[4]);
    assert.equal(p.tables.replica_trace.rows.find(r=>r[0]===a.index)[11],null);
    const single=await simulate(read({task:'ensembleRun',seed:id}));
    assert.deepEqual(b.frame,single.rows.at(-1).frame);
  }
  assert.notDeepEqual(p.rows[0].frame,p.rows[p.segments[1].start].frame);
  const stats=p.tables.replica_spread;
  near(stats.rows[0][stats.columns.indexOf('seed_mean_K')],avg(p.tables.replica_temperature.rows.map(r=>r[4])));
});
test('short NPT keeps production volume and pressure, never invents statistical precision or zero split',async()=>{
  const controls=read({steps:5,equilibration:4,ensemble:'npt',barostatInterval:1});
  const missing=await simulate(controls);
  assert.equal(missing.tables.replica_pressure,undefined);
  const p=await simulate(controls,(f,o)=>({...mock(f,o),stress:[[0,0,0],[0,0,0],[0,0,0]]}));
  for(const t of ['volume','temperature','pressure','potential']){
    for(const row of p.tables['replica_'+t].rows){
      assert.equal(row[3],1);assert.ok(Number.isFinite(row[4]));assert.equal(row[12],1);
      assert.ok(row.slice(5,12).every(v=>v===null));assert.equal(row[13],null);
    }
  }
  const stats=p.tables.replica_spread;
  assert.equal(stats.rows[0][stats.columns.indexOf('seed_se_K')],null);
  assert.ok(p.rows[0].warnings.includes('replicaShort'));
  const c=new AbortController();
  await assert.rejects(simulate(read(),mock,{signal:c.signal,onStep:p=>{if(p.step===2)c.abort();}}),e=>e.name==='AbortError');
});
test('installed NEP89 at 300 K, three seeds and a separate replay of the middle seed',
  {skip:!process.env.RDT_MODEL_FIXTURES&&'NEP89'},async t=>{
    const values={steps:180,dt:.35,equilibration:30,saveEvery:15,tauFs:30};
    const p=await simulate(read(values),calculate);
    const replay=await simulate(read({...values,task:'ensembleRun',seed:31}),calculate);
    const seg=p.segments[1];
    const fields=({frame,energy,temperature,forces})=>({frame,energy,temperature,forces});
    assert.deepEqual(p.rows.slice(seg.start,seg.start+seg.count).map(fields),replay.rows.map(fields));
    for(const x of p.tables.replica_temperature.rows)assert.equal(x[3],150);
    assert.equal(new Set(p.tables.replica_temperature.rows.map(r=>r[4])).size,3);
    t.diagnostic(JSON.stringify({T:p.tables.replica_temperature.rows.map(r=>[r[2],r[4],r[10],r[12]])}));
});
