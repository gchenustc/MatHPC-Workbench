import test from 'node:test';
import assert from 'node:assert/strict';
import {readTask} from '../web/structure/potential-tasks.mjs';
import {runPotentialTask} from '../web/structure/potential-engine.mjs';
import {temperatureSchedule,dynamicsPlan,editableStages} from '../web/structure/potential-dynamics.mjs';
import {outputFiles} from '../web/structure/potential-output.mjs';
import {tableLines,xColumn} from '../web/structure/potential-data-view.mjs';
import {resultFromRun,resultArchive,openResult,resultFiles,resultDat} from '../web/structure/potential-results.mjs';
const frame={units:'angstrom',cell:[[5,0,0],[0,5,0],[0,0,5]],origin:[0,0,0],pbc:[true,true,true],
  atoms:[{position:[0,0,0],element:'Si'},{position:[1.35,1.35,1.35],element:'Si'}]};
const read=(task,extra={},f=frame)=>readTask({task,model:'nep89',steps:2,temperature:300,peakTemperature:900,
  ...(task==='md'?{}:{endTemperature:100}),holdSteps:1,coolSteps:2,seed:473,dt:.25,...extra},f);
const run=(task,extra)=>runPotentialTask(frame,read(task,extra));
const roundtrip=async r=>openResult(await resultArchive(resultFromRun(r,frame)));
test('reported ensemble follows the current stage even after a pressure trial',async()=>{
  const row={ensemble:'npt',temperature:300,endTemperature:350,startPressure:0,endPressure:1,steps:2,barostatInterval:1};
  const settings=read('protocol',{stages:[row,{ensemble:'nve',steps:2},row]});
  const events=[];
  const p=await roundtrip(await runPotentialTask(frame,settings,{progress:e=>{
    if(Number.isFinite(e.energy)&&e.phase!=='complete')events.push([e.step,e.phase]);
  }}));
  assert.deepEqual(events,[[0,'npt'],[1,'npt'],[2,'npt'],[3,'nve'],[4,'nve'],[5,'npt'],[6,'npt']]);
  assert.ok(p.rows.slice(3,5).every(r=>r.targetPressure===null&&r.targetTemperature===null));
});
test('stage ends are actual saved boundaries, distinct from the last frame of a continuous run',async()=>{
  const p=await roundtrip(await run('anneal'));
  const output=(scope,source=p)=>Object.fromEntries(outputFiles(source,{level:'custom',scope,every:99,
    thermalEvery:99,includeLast:false}).map(f=>[f.name,f.text]));
  assert.deepEqual(JSON.parse(output('final')['export.json']).structureFrames,[5]);
  const saved=output('stageEnds'),m=JSON.parse(saved['export.json']);
  assert.deepEqual(m.structureFrames,[2,3,5]);
  assert.deepEqual(m.statisticsFrames,[2,3,5]);
  for(const name of ['frames.dat','thermo.dat','analysis-stages.dat'])
    assert.deepEqual(saved[name].trim().split('\n').slice(1).map(line=>Number(line.split('\t')[0])),[2,3,5]);
  const damaged=structuredClone(p);
  damaged.rows[2].stage=2;
  assert.throws(()=>output('stageEnds',damaged),/阶段/);
  const one=await roundtrip(await run('md'));
  assert.throws(()=>output('stageEnds',one),/阶段/);
});
test('anneal and quench become editable stages without changing bath, trial or time targets',()=>{
  for(const task of ['anneal','quench'])for(const ensemble of ['nvt','npt']){
    const v={task,ensemble,temperature:335,peakTemperature:1200,endTemperature:275,dt:.25,
      pressureGPa:3,barostatInterval:2,initialK:190,steps:6,holdSteps:3,coolSteps:8};
    const stages=editableStages(v);
    assert.deepEqual(stages.map(s=>[s.linkT,s.holdT]),[[false,false],[true,true],[true,false]]);
    assert.deepEqual(dynamicsPlan({...v,task:'protocol',stages}),dynamicsPlan(v));
    assert.deepEqual(temperatureSchedule(read('protocol',{...v,task:'protocol',stages})),temperatureSchedule(read(task,v)));
  }
  assert.throws(()=>editableStages({task:'ramp'}));
  assert.throws(()=>editableStages({task:'anneal',peakTemperature:0}));
});
test('fresh velocities use their own initial T once, including an NVE first stage',async()=>{
  const single=await run('md',{ensemble:'nvt',initialK:110,temperature:700});
  const row={ensemble:'nvt',temperature:700,endTemperature:700,steps:1};
  const split=await run('protocol',{initialK:110,stages:[row,row]});
  assert.deepEqual(split.series[0].map(r=>r.frame.atoms),single.series[0].map(r=>r.frame.atoms));
  const p=await roundtrip(split);
  assert.equal(p.settings.initialK,110);
  assert.ok(Math.abs(p.rows[0].temperature-110)<1e-8);
  assert.equal(p.rows[0].targetTemperature,700);
  const cold=await roundtrip(await run('protocol',{initialK:0,stages:[{ensemble:'nve',steps:1},row]}));
  assert.equal(cold.rows[0].temperature,0);
  assert.equal(cold.rows[1].targetTemperature,null);
  assert.equal(cold.rows[2].targetTemperature,700);
  for(const initialK of [NaN,-.1,5001]){
    assert.throws(()=>read('protocol',{initialK,stages:[row,row]}));
    assert.throws(()=>read('md',{initialK,ensemble:'npt'}));
  }
});
test('temperature programs accept NPT and export only actual volume attempts',async()=>{
  for(const task of ['ramp','anneal','quench']){
    const args={ensemble:'npt',pressureGPa:2.5,initialK:123,tauFs:42,barostatInterval:1,volumeStep:.25};
    const settings=read(task,args);
    assert.ok(settings.stages.every(p=>p.mode==='npt'&&p.tauFs===42&&p.volumeStep===.25));
    const p=await roundtrip(await run(task,args));
    assert.ok(Math.abs(p.rows[0].temperature-123)<1e-7);
    assert.ok(p.rows.every(r=>r.targetPressure===2.5));
    assert.equal(p.tables.barostat_trials.rows.length,settings.steps);
    assert.ok(p.tables.barostat_trials.rows.every(row=>row[4]===2.5));
    assert.throws(()=>read(task,{ensemble:'nve'}));
    assert.throws(()=>read(task,args,{...frame,pbc:[true,true,false]}));
    const legacy=read(task);
    assert.ok(legacy.stages.every(row=>row.mode==='nvt'&&!Object.hasOwn(row,'pressureGPa')));
    assert.deepEqual(legacy,read(task,{ensemble:'nvt',pressureGPa:NaN}));
  }
});
test('local bath controls override only the chosen stage and share a plan with the run',async()=>{
  const row={ensemble:'npt',temperature:300,endTemperature:300,startPressure:0,endPressure:0,steps:4};
  const values={tauFs:25,barostatInterval:2,volumeStep:1,stages:[row,{...row,tauFs:15,barostatInterval:3,volumeStep:.2}]};
  const s=read('protocol',values);
  assert.deepEqual(s.stages.map(x=>[x.tauFs,x.barostatInterval,x.volumeStep]),[[25,2,1],[15,3,.2]]);
  assert.deepEqual(dynamicsPlan({task:'protocol',...values}).stages.map(x=>x.trials),[2,1]);
  const p=await roundtrip(await run('protocol',values));
  assert.deepEqual(p.tables.barostat_trials.rows.map(x=>x[0]),[2,4,7]);
  assert.throws(()=>read('protocol',{stages:[row,{...row,barostatInterval:5}]}),/第 2 段/);
});
test('quench and annealing keep exactly one copy of each boundary and distinguish measured and bath T',async()=>{
  for(const task of ['quench','anneal']){
    const r=await run(task),p=await roundtrip(r),points=r.summaries[0].points;
    assert.deepEqual(points.map(m=>m.targetTemperature),[300,600,900,900,500,100]);
    assert.deepEqual(points.map(m=>m.stage),[1,1,1,2,3,3]);
    assert.deepEqual(p.tables.stages.rows.map(q=>q.slice(0,5)),[[2,1,1,2,.5],[3,2,3,3,.75],[5,3,4,5,1.25]]);
    assert.notEqual(points.at(-1).temperature,100);
    assert.equal(p.tables.displacement.rows[0][2],0);
    assert.ok(p.tables.displacement.rows.at(-1)[2]>0);
    assert.equal(p.tables.displacement.rows.length,6);
  }
});
test('three NPT stages ramp, hold and release the pressure in the run and the archived trials',async()=>{
  const stages=[[0,2],[2,2],[2,0]].map(([startPressure,endPressure])=>({
    ensemble:'npt',steps:2,temperature:300,endTemperature:300,startPressure,endPressure
  }));
  const runResult=await run('protocol',{stages,barostatInterval:1});
  const targets=[1,2,2,2,1,0];
  assert.deepEqual(runResult.summaries[0].points.filter(p=>p.volumeMove).map(p=>p.targetPressure),targets);
  const archived=await roundtrip(runResult);
  assert.deepEqual(archived.tables.barostat_trials.rows.map(row=>row[4]),targets);
});
test('heating / cooling and signed pressure schedules reach the endpoint exactly',async()=>{
  assert.deepEqual(temperatureSchedule(read('ramp',{endTemperature:650})).map(x=>x.temperature),[300,475,650]);
  assert.deepEqual(temperatureSchedule(read('ramp')).map(x=>x.temperature),[300,200,100]);
  const r=await run('load',{startPressure:10,endPressure:-2,barostatInterval:1});
  const p=await roundtrip(r);
  assert.deepEqual(p.tables.displacement.rows.map(q=>q[5]),[10,4,-2]);
  assert.ok(r.summaries[0].points.slice(1).every(x=>Math.abs(x.volumeMove)===1));
  assert.ok([0,.5,1].includes(p.tables.stages.rows[0][7]));
  assert.notEqual(r.summaries[0].points.at(-1).instantPressure,-2);
});
test('splitting a deterministic or Langevin trajectory does not reset velocities or the random stream',async()=>{
  for(const ensemble of ['nve','nvt']){
    const row={temperature:300,endTemperature:300,ensemble,steps:2};
    const one=await run('md',{ensemble,steps:4}),two=await run('protocol',{stages:[row,row]});
    assert.equal(two.series[0].length,5);
    assert.deepEqual(two.series[0].map(p=>p.frame.atoms),one.series[0].map(p=>p.frame.atoms));
    assert.deepEqual(two.summaries[0].points.map(p=>p.timeFs),[0,.25,.5,.75,1]);
  }
});
test('a thermostat can be switched off and a barostat can be introduced mid-run',async()=>{
  const a={ensemble:'nvt',temperature:300,endTemperature:400,steps:1},b={ensemble:'nve',steps:2},
    c={...a,ensemble:'npt',startPressure:1,endPressure:0,steps:2};
  const r=await run('protocol',{stages:[a,b,c],barostatInterval:2}),p=await roundtrip(r);
  assert.deepEqual(p.tables.displacement.rows.map(q=>q.slice(3)),[[1,300,null],[1,400,null],[2,null,null],[2,null,null],[3,350,.5],[3,400,0]]);
  assert.equal(p.tables.stages.rows[1][7],null);
  assert.ok([0,1].includes(p.tables.stages.rows[2][7]));
  assert.ok(r.summaries[0].points[2].kineticEnergy>0);
});
test('protocol errors identify the affected stage in both languages and never round step counts',()=>{
  const a={ensemble:'nve',steps:1,temperature:0};
  const b={ensemble:'npt',steps:2,temperature:300,endTemperature:400,startPressure:0,endPressure:1};
  for(const key of ['temperature','endTemperature','startPressure','endPressure','steps']){
    for(const value of key==='steps'?[NaN,0,1.5,501]:[NaN,Infinity]){
      assert.throws(()=>read('protocol',{stages:[a,{...b,[key]:value}]}),
        e=>e.message.startsWith('第 2 段 · ')&&e.english.startsWith('Stage 2 · '));
    }
  }
  assert.throws(()=>read('protocol',{stages:[a,b],barostatInterval:3}),e=>e.code==='barostatInterval'&&/Stage 2/.test(e.english));
  const stages=read('protocol',{stages:[a,b,{...a,temperature:NaN}]}).stages;
  assert.equal(stages[1].barostatInterval,2);
  assert.equal(stages[2].temperature,0);
});
test('invalid settings and constraints are rejected before launching the model',()=>{
  const row={ensemble:'nve',steps:1,temperature:0};
  for(const stages of [[row],Array(13).fill(row),[row,{...row,steps:0}],[row,{...row,ensemble:'npt'}]])
    assert.throws(()=>read('protocol',{stages}));
  assert.throws(()=>read('anneal',{peakTemperature:50}));
  assert.throws(()=>read('quench',{endTemperature:0}));
  assert.throws(()=>read('load',{endPressure:Infinity}));
  assert.throws(()=>read('load',{}, {...frame,pbc:[false,false,false]}));
  assert.throws(()=>read('ramp',{}, {...frame,atoms:frame.atoms.map(a=>({...a,movable:[false,true,true]}))}));
});

const stagedRamp=[
  {ensemble:'nve',temperature:300,steps:3},
  {ensemble:'npt',temperature:300,endTemperature:400,startPressure:0,endPressure:10,steps:5},
  {ensemble:'npt',temperature:400,endTemperature:300,startPressure:10,endPressure:-2,steps:4}
];

test('adjacent NPT stages restart trial intervals locally and keep the full target schedule',async()=>{
  const r=await run('protocol',{stages:stagedRamp,barostatInterval:2});
  const points=r.summaries[0].points;
  assert.deepEqual(points.filter(p=>p.volumeMove).map(p=>[p.step,p.stage,p.timeFs,p.targetTemperature,p.targetPressure]),
    [[5,2,1.25,340,4],[7,2,1.75,380,8],[10,3,2.5,350,4],[12,3,3,300,-2]]);
  assert.equal(points[8].targetPressure,10);
  assert.equal(points[8].volumeMove,0);
  assert.deepEqual(points.slice(0,4).map(p=>p.targetPressure),[null,null,null,null]);
  assert.deepEqual(r.tables.stages.rows.map(row=>row.slice(0,5)),[[3,1,1,3,.75],[8,2,4,8,2],[12,3,9,12,3]]);
});

test('the frame-independent plan matches integration boundaries, bath values and inherited velocities',()=>{
  const input={task:'protocol',stages:stagedRamp,dt:.25,barostatInterval:2};
  const plan=dynamicsPlan(input),[a,b,c]=plan.stages;
  assert.deepEqual([plan.steps,plan.dt,plan.durationFs],[12,.25,3]);
  assert.deepEqual(plan.stages.map(p=>[p.firstStep,p.lastStep,p.startFs,p.endFs,p.durationFs,p.start,p.trials]),
    [[1,3,0,.75,.75,'fresh',0],[4,8,.75,2,1.25,'previous',2],[9,12,2,3,1,'previous',2]]);
  assert.deepEqual([a.pressure,a.bath,a.lastTrial,a.missesEndPressure],[null,null,null,false]);
  assert.deepEqual([b.pressure,b.bath,b.missesEndPressure],[[0,10],[300,400],true]);
  assert.deepEqual(b.lastTrial,{step:7,localStep:4,temperature:380,pressureGPa:8});
  assert.deepEqual(c.lastTrial,{step:12,localStep:4,temperature:300,pressureGPa:-2});
  assert.equal(c.missesEndPressure,false);
  assert.equal(dynamicsPlan({...input,initialK:0}).drawK,0);
  assert.equal(dynamicsPlan({...input,initialK:210}).drawK,210);
  assert.equal(dynamicsPlan({...input,start:'velocities',initialK:NaN}).drawK,null);
  assert.equal(dynamicsPlan({task:'md',ensemble:'npt',temperature:500,initialK:250}).drawK,250);
  assert.equal(dynamicsPlan({task:'ramp',temperature:285,endTemperature:700}).drawK,285);
  assert.equal(dynamicsPlan({...input,start:'velocities'}).stages[0].start,'velocities');
  for(const dt of [NaN,0,2.1])assert.throws(()=>dynamicsPlan({...input,dt}));
  for(const barostatInterval of [NaN,0,1.1,5])assert.throws(()=>dynamicsPlan({...input,barostatInterval}),/段/);
  assert.throws(()=>dynamicsPlan({task:'single'}));
});

test('uneven pressure schedules use the same interpolated targets as the integrator',()=>{
  for(const steps of [1,2,3,7,10,17,30,51,128,499,500]){
    for(const barostatInterval of new Set([1,Math.min(2,steps),Math.ceil(steps/3),steps])){
      const input={stages:[stagedRamp[0],{...stagedRamp[1],steps,startPressure:12,endPressure:-1}],barostatInterval,dt:.013};
      const plan=dynamicsPlan({task:'protocol',...input}).stages[1];
      const timeline=temperatureSchedule(read('protocol',input));
      const actual=timeline.filter(p=>p.mode==='npt'&&p.localStep%barostatInterval===0);
      assert.equal(plan.trials,actual.length);
      assert.equal(plan.lastTrial.pressureGPa,actual.at(-1).pressureGPa);
      assert.equal(plan.lastTrial.temperature,actual.at(-1).temperature);
      assert.equal(plan.endFs,(timeline.length-1)*.013);
      assert.equal(plan.missesEndPressure,steps%barostatInterval!==0);
    }
  }
  const [fixed]=dynamicsPlan({task:'md',ensemble:'npt',steps:5,barostatInterval:2,pressureGPa:5}).stages;
  assert.deepEqual([fixed.trials,fixed.lastTrial.step,fixed.lastTrial.pressureGPa,fixed.missesEndPressure],[2,4,5,false]);
  const [load]=dynamicsPlan({task:'load',startPressure:10,endPressure:0,steps:5,barostatInterval:2}).stages;
  assert.deepEqual([load.trials,load.lastTrial.step,load.lastTrial.pressureGPa,load.missesEndPressure],[2,4,2,true]);
});

test('the optional trial table joins observed moves to global frames, stage steps, charts and DAT',async()=>{
  const p=await roundtrip(await run('protocol',{stages:stagedRamp,barostatInterval:2}));
  const t=p.tables.barostat_trials;
  assert.deepEqual(t.columns,['frame','stage','local_step','time_fs','target_GPa','instant_GPa','accepted']);
  assert.deepEqual(t.rows.map(x=>x.slice(0,5)),[[5,2,2,1.25,4],[7,2,4,1.75,8],[10,3,2,2.5,4],[12,3,4,3,-2]]);
  for(const [index,stage,local,time,target,pressure,accepted] of t.rows){
    const obs=p.rows[index];
    assert.deepEqual([obs.step,obs.stage,obs.timeFs,obs.targetPressure,obs.instantPressure,obs.volumeMove],
      [index,stage,time,target,pressure,accepted?1:-1]);
  }
  const key='barostat_trials',x=xColumn(key,t);
  assert.equal(t.columns[x],'time_fs');
  const lines=tableLines(t,{table:key,x,y:4},(_,en)=>en);
  assert.deepEqual(lines.map(l=>[l.x,l.y,l.refs]),[[[1.25,1.75],[4,8],[5,7]],[[2.5,3],[4,-2],[10,12]]]);
  const dat=(await resultFiles(p)).find(f=>f.name==='properties/barostat_trials.dat');
  assert.equal(new TextDecoder().decode(dat.bytes),resultDat(t));
  const selected=outputFiles(p,{level:'custom',properties:true,scope:'range',first:6,last:9},
    {properties:[key],columns:{[key]:['target_GPa','accepted']}});
  const subset=selected.find(f=>f.name==='analysis-barostat_trials.dat').text.trim().split('\n');
  assert.deepEqual(subset,['# frame\ttarget_GPa\taccepted','5\t4\t'+t.rows[0][6],'7\t8\t'+t.rows[1][6]]);
  for(const field of [0,1,2,3,4,5,6]){
    const altered=structuredClone(p);
    altered.tables.barostat_trials.rows[0][field]+=1;
    await assert.rejects(resultArchive(altered),/数据不一致/);
  }
  const legacy=structuredClone(p);
  delete legacy.tables.barostat_trials;
  assert.deepEqual(await openResult(await resultArchive(legacy)),legacy);
});

test('constant NPT and ramps report real attempts, never thermostat-only or scheduled-but-skipped frames',async()=>{
  for(const opts of [{task:'md',ensemble:'npt',pressureGPa:-2},{task:'load',startPressure:14,endPressure:0}]){
    const p=await roundtrip(await run(opts.task,{...opts,steps:7,barostatInterval:5}));
    const rows=p.tables.barostat_trials.rows;
    assert.equal(rows.length,1);
    assert.deepEqual(rows[0].slice(0,5),[5,1,5,1.25,opts.task==='md'?-2:4]);
    assert.equal(rows[0][5],p.rows[5].instantPressure);
    assert.equal(rows[0][6],p.rows[5].volumeMove===1?1:0);
  }
  for(const task of ['ramp','anneal','quench']){
    const p=await roundtrip(await run(task));
    assert.ok(!('barostat_trials' in p.tables));
  }
});
