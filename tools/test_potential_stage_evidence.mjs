import test from 'node:test';
import assert from 'node:assert/strict';
import {readTask} from '../web/structure/potential-tasks.mjs';
import {runPotentialTask} from '../web/structure/potential-engine.mjs';
import {resultFromRun,resultArchive,resultFiles,resultDigest,openResult,openResultFiles} from '../web/structure/potential-results.mjs';
import {outputFiles} from '../web/structure/potential-output.mjs';
import {segmentDiagnostics} from '../web/structure/potential-workflow.mjs';

const f={units:'angstrom',origin:[1,2,3],cell:[[5,0,0],[.1,5,0],[0,0,5]],pbc:[true,true,true],
  atoms:[{element:'Si',id:13,position:[1,2,3]},{element:'Si',id:5,position:[2.35,3.35,4.35]}]};
const bath={ensemble:'nvt',steps:2,temperature:300,endTemperature:500};
const load={...bath,ensemble:'npt',startPressure:0,endPressure:2,barostatInterval:1};
const plan={task:'protocol',stages:[load,{ensemble:'nve',steps:1},{...load,steps:3,barostatInterval:2},bath]};
async function calculate(v,frame=f){
  const s=readTask({model:'nep89',dt:.013,seed:473,initialK:180,...v},frame);
  return resultFromRun(await runPotentialTask(frame,s),frame);
}
const roundtrip=async p=>openResult(await resultArchive(p));
async function reject(p,edit){
  const other=structuredClone(p);
  edit(other);
  await assert.rejects(resultArchive(other),/数据不一致/);
}

test('stage evidence follows local steps, including NVE, untried endpoints and disabled property exports',async()=>{
  const p=await roundtrip(await calculate(plan));
  assert.deepEqual(p.rows.map(r=>[r.stage,r.targetTemperature,r.targetPressure]),[
    [1,300,0],[1,400,1],[1,500,2],[2,null,null],[3,300+200/3,2/3],[3,300+400/3,4/3],[3,500,2],[4,400,null],[4,500,null]]);
  assert.deepEqual(p.tables.barostat_trials.rows.map(r=>r.slice(0,3)),[[1,1,1],[2,1,2],[5,3,2]]);
  const files=outputFiles(p,{level:'custom',scope:'stageEnds',properties:false});
  assert.ok(files.every(x=>!x.name.startsWith('analysis-')));
  assert.deepEqual(JSON.parse(files.find(x=>x.name==='export.json').text).statisticsFrames,[2,3,6,8]);
  delete p.tables.barostat_trials; // v1 before the optional trial table
  assert.deepEqual(await roundtrip(p),p);
  await reject(p,q=>q.rows[1].volumeMove=0);
  await reject(p,q=>q.rows[4].volumeMove=1);
  await reject(p,q=>q.settings.stages[2].barostatInterval=1);
});

test('a recomputed file checksum cannot legitimize controls inconsistent with the trajectory',async()=>{
  const files=new Map((await resultFiles(await calculate(plan))).map(x=>[x.name,x.bytes]));
  const read=k=>JSON.parse(new TextDecoder().decode(files.get(k)));
  const write=(k,v)=>files.set(k,new TextEncoder().encode(JSON.stringify(v)+'\n'));
  const input=read('input.json'),manifest=read('manifest.json');
  Object.assign(input.settings.stages[0],{endTemperature:987,endPressure:123});
  write('input.json',input);
  const bytes=files.get('input.json');
  Object.assign(manifest.members.find(m=>m.name==='input.json'),{bytes:bytes.length,sha256:await resultDigest(bytes)});
  write('manifest.json',manifest);
  await assert.rejects(openResultFiles(files),/数据不一致/);
});

test('matching derived files do not excuse contradictory targets, stage boundaries or displacements',async()=>{
  const p=await calculate(plan);
  for(const edit of [
    q=>Object.assign(q.rows[1],{targetTemperature:777,targetPressure:-9}),
    q=>q.rows[1].targetTemperature=777,
    q=>q.rows[3].targetPressure=0,
    q=>q.rows[3].targetTemperature=300,
    q=>q.rows[6].stage=4,
    q=>q.rows[8].step++,
    q=>q.rows[6].timeFs+=.001,
    q=>q.settings.steps++,
    q=>q.settings.stages[2].steps=Number.MAX_SAFE_INTEGER,
    q=>q.settings.stages[1].steps=0,
    q=>q.settings.stages[1].endTemperature=500,
    q=>q.tables.displacement.rows[5][2]+=.5,
    q=>q.settings.stages[0].barostatInterval=0,
    q=>q.settings.stages[0].pressureGPa=-1001,
    q=>q.settings.stages[3].endTemperature=null,
    q=>q.tables.displacement.rows.pop(),
    q=>q.tables.stages.rows.pop(),
    q=>q.tables.displacement.columns.reverse(),
    q=>q.tables.stages.columns.reverse(),
    q=>q.rows[6].frame.atoms.reverse()
  ])await reject(p,edit);
  for(const name of ['stages','displacement']){
    for(const i of p.tables[name].columns.keys())await reject(p,q=>q.tables[name].rows[0][i]+=.1);
  }
});

test('single-stage NPT also requires trial cadence, without imposing it on sampled ensembles',async()=>{
  for(const endPressure of [0,2]){
    const p=await roundtrip(await calculate({task:'md',ensemble:'npt',steps:3,pressureGPa:0,endPressure,barostatInterval:2}));
    delete p.tables.barostat_trials;
    await reject(p,q=>q.rows[2].volumeMove=0);
    await reject(p,q=>q.rows[1].volumeMove=-1);
    await reject(p,q=>q.rows[3].targetPressure=3);
  }
  const p=await roundtrip(await calculate({task:'ensembleRun',ensemble:'npt',steps:7,barostatInterval:2,saveEvery:3}));
  assert.deepEqual(p.rows.map(r=>r.step),[0,3,6,7]);
  assert.equal(p.tables.barostat_trials,undefined);
});

test('a thermal bath cannot be relabelled as microcanonical, even before serialization',async()=>{
  for(const rules of [[],[{kind:'distance',ids:[1,2],mode:'spring',k:20,target:2.3}]]){
    const p=await calculate({task:'md',...bath,steps:3,rules});
    await reject(p,q=>q.settings.mode='nve');
    p.settings.mode='nve';
    assert.equal(segmentDiagnostics(p,0).metrics.some(m=>m.key==='energy'),false);
    if(rules.length)assert.equal(segmentDiagnostics(p,0).restraintStatus,'unverified');
  }
  const p=await roundtrip(await calculate({task:'md',ensemble:'nve',steps:3}));
  assert.ok(segmentDiagnostics(p,0).metrics.some(m=>m.key==='energy'));
  for(const edit of [
    q=>q.rows[2].targetTemperature=300,q=>q.rows[2].targetPressure=0,q=>q.rows[2].volumeMove=1,
    q=>q.settings.tauFs=100,q=>q.rows[1].frame.atoms.reverse(),q=>q.rows[2].frame.cell[1][0]+=.1
  ])await reject(p,edit);
});

test('only accepted isotropic volume proposals can change the integration cell',async()=>{
  const p=await roundtrip(await calculate({task:'md',ensemble:'npt',steps:3,pressureGPa:0,barostatInterval:1}));
  assert.equal(p.rows[1].volumeMove,1);
  assert.notEqual(p.rows[1].volume,p.rows[0].volume);
  await reject(p,q=>{
    q.rows[1].volumeMove=-1;
    q.tables.barostat_trials.rows[0][6]=0;
  });
  // Shearing the box preserves volume, but cannot result from the isotropic move.
  await reject(p,q=>q.rows[1].frame.cell[1][0]+=.1);
  await reject(p,q=>q.settings.volumeStep=.001);
  await reject(p,q=>q.settings.volumeStep=6);
  // Zero change is possible for an accepted zero-width draw. Rejected and
  // untried moves must also preserve the cell, regardless of the reported sign.
  const unchanged=structuredClone(p);
  for(const row of unchanged.rows.slice(1)){
    row.frame.cell=structuredClone(p.rows[0].frame.cell);
    row.volume=p.rows[0].volume;
  }
  await roundtrip(unchanged);
  const slow=await roundtrip(await calculate({task:'md',ensemble:'npt',steps:3,barostatInterval:2}));
  await reject(slow,q=>q.rows[1].frame.cell[1][0]+=.1);
  const staged=await roundtrip(await calculate(plan));
  await reject(staged,q=>q.rows[3].frame.cell[1][0]+=.1);
});

test('generated protocols and nonperiodic stages keep their own clocks and pressure availability',async()=>{
  for(const task of ['ramp','load','anneal','quench']){
    const p=await roundtrip(await calculate({task,steps:2,holdSteps:1,coolSteps:3,ensemble:'npt',barostatInterval:1}));
    await reject(p,q=>q.settings.stages[0].temperature++);
  }
  const frame={...f,cell:null,pbc:[false,false,false]};
  const p=await roundtrip(await calculate({task:'protocol',stages:[{ensemble:'nve',steps:1},bath]},frame));
  assert.equal(p.tables.barostat_trials,undefined);
  assert.ok(p.tables.stages.rows.every(row=>row[6]===null&&row[7]===null));
  await reject(p,q=>q.tables.stages.rows[0][6]=0);
});
