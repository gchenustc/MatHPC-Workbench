import test from 'node:test';
import assert from 'node:assert/strict';
import {readTask} from '../web/structure/potential-tasks.mjs';
import {runPotentialTask} from '../web/structure/potential-engine.mjs';
import {dynamicsPlan} from '../web/structure/potential-dynamics.mjs';
import {pointTable,readSettings,saveSettings} from '../web/structure/energy-plan.mjs';
import {resultFromRun,resultArchive,openResult} from '../web/structure/potential-results.mjs';
import {outputFiles} from '../web/structure/potential-output.mjs';
import {runSummary} from '../web/structure/potential-run-summary.mjs';

const frame={units:'angstrom',cell:[[5,0,0],[0,5,0],[0,0,5]],origin:[0,0,0],pbc:[true,true,true],
  atoms:[{position:[0,0,0],element:'Si'},{position:[1.35,1.35,1.35],element:'Si'}]};
const base={task:'md',model:'nep89',ensemble:'nvt',steps:6,dt:.1,seed:23,tauFs:20,temperature:300,initialK:175};
const read=(options,f=frame)=>readTask({...base,...options},f);
const run=(options,f=frame)=>runPotentialTask(f,read(options,f));
const roundtrip=async (r,f=frame)=>openResult(await resultArchive(resultFromRun(r,f)));
const summary=(s,en=true)=>Object.fromEntries(runSummary(s,frame,en).flatMap(g=>g.items));
const targets=p=>p.rows.map(r=>[r.targetTemperature,r.targetPressure]);

test('single-stage targets validate both endpoints, including signed pressure and positive temperatures below 1 mK',()=>{
  for(const [key,bad] of [
    ['temperature',[0,-1,5000.1]],['endTemperature',[0,-1,5000.1]],
    ['pressureGPa',[-1001,1001]],['endPressure',[-1001,1001]]
  ]){
    for(const value of [...bad,NaN,Infinity,null,'300']){
      const input={...base,ensemble:'npt',[key]:value};
      const invalid=e=>e.code===key&&!!e.message&&!!e.english;
      assert.throws(()=>read(input),invalid);
      assert.throws(()=>dynamicsPlan(input),invalid);
    }
  }
  const s=read({ensemble:'npt',temperature:.0002,endTemperature:5000,pressureGPa:-1000,endPressure:1000});
  assert.deepEqual(readSettings(saveSettings(s,frame.pbc)),{...s,pbc:frame.pbc});
  assert.equal(read({temperature:5000,endTemperature:.0002}).endTemperature,.0002);
  assert.deepEqual(read({pressureGPa:NaN,endPressure:Infinity}),read({}));
  assert.throws(()=>read({ensemble:'npt',endPressure:2,fixed:'1 x'}),/NVE/);
});

test('omitted and equal endpoints keep legacy settings, trajectory and DAT for NVT, NPT and RATTLE',async()=>{
  for(const opts of [{},{ensemble:'npt',pressureGPa:-2,barostatInterval:2},{fixed:'1 x'}]){
    const old=await run(opts),same=await run({...opts,endTemperature:300,endPressure:opts.pressureGPa});
    assert.deepEqual(same,old);
    assert.ok(!Object.hasOwn(same.settings,'endTemperature')&&!Object.hasOwn(same.settings,'endPressure'));
    const p=await roundtrip(same);
    assert.ok(p.rows.every(r=>r.targetTemperature===300&&r.targetPressure===(opts.pressureGPa??null)));
    assert.equal(summary(p.settings)['Bath target'],'300 K');
    assert.equal(summary(p.settings)['Sampling temperature'],'175 K');
  }
});

test('NVE ignores hidden targets and uses only the velocity draw, including zero',async()=>{
  const opts={...base,ensemble:'nve',initialK:0,temperature:NaN,endTemperature:NaN,pressureGPa:NaN,endPressure:NaN};
  const plan=dynamicsPlan(opts),p=await roundtrip(await run(opts));
  assert.deepEqual([plan.drawK,plan.stages[0].bath,plan.stages[0].pressure],[0,null,null]);
  assert.equal(p.rows[0].temperature,0);
  assert.ok(p.rows.every(r=>r.targetTemperature===null&&r.targetPressure===null));
  assert.ok(!('Bath target' in summary(p.settings))&&!('External pressure' in summary(p.settings)));
});

test('NEP89 NPT ramps both targets with the same trajectory as equivalent consecutive stages',async()=>{
  const options={ensemble:'npt',temperature:300,endTemperature:900,pressureGPa:3,endPressure:-3,barostatInterval:2};
  const single=await run(options),p=await roundtrip(single);
  const staged=await run({task:'protocol',barostatInterval:2,stages:[
    {ensemble:'npt',steps:2,temperature:300,endTemperature:500,startPressure:3,endPressure:1},
    {ensemble:'npt',steps:4,temperature:500,endTemperature:900,startPressure:1,endPressure:-3}
  ]});
  assert.deepEqual(single.series,staged.series);
  assert.equal(p.settings.mode,'npt');
  assert.ok(!p.settings.stages&&p.rows.every(r=>r.stage===null));
  assert.deepEqual(targets(p),[[300,3],[400,2],[500,1],[600,0],[700,-1],[800,-2],[900,-3]]);
  assert.ok(Math.abs(p.rows[0].temperature-175)<1e-9);
  assert.notEqual(p.rows.at(-1).temperature,900);
  assert.deepEqual(p.tables.barostat_trials.rows.map(r=>[r[0],r[4]]),[[2,1],[4,-1],[6,-3]]);
  assert.equal(summary(p.settings)['Bath target'],'300 → 900 K');
  assert.equal(summary(p.settings,false)['外压'],'3 → -3 GPa');
  assert.match(single.evolution.dat,/target_temperature_K\ttarget_pressure_GPa/);
  assert.match(single.evolution.dat,/\t900\t-3\n$/);
  assert.match(pointTable(single,0,3),/# target_temperature_K 600\n# target_pressure_GPa 0/);
  const files=outputFiles(p,{level:'custom',scope:'ends',structures:false},{columns:{thermo:['target_K','P_target_GPa']}});
  assert.equal(files.find(f=>f.name==='thermo.dat').text,'# frame\ttarget_K\tP_target_GPa\n0\t300\t3\n6\t900\t-3\n');
  for(const key of ['targetTemperature','targetPressure']){
    const altered=structuredClone(p);
    altered.rows[1][key]+=1;
    await assert.rejects(resultArchive(altered),/数据不一致/);
  }
});

test('an uneven barostat interval reports the last actual target and preserves the skipped pressure endpoint',async()=>{
  const opts={...base,ensemble:'npt',steps:7,temperature:100,endTemperature:800,pressureGPa:14,endPressure:0,barostatInterval:5};
  const [plan]=dynamicsPlan(opts).stages;
  assert.deepEqual([plan.bath,plan.pressure,plan.trials,plan.missesEndPressure],[[100,800],[14,0],1,true]);
  assert.deepEqual(plan.lastTrial,{step:5,localStep:5,temperature:600,pressureGPa:4});
  const p=await roundtrip(await run(opts));
  assert.deepEqual(p.tables.barostat_trials.rows.map(r=>r.slice(0,5)),[[5,1,5,.5,4]]);
  assert.deepEqual(targets(p).at(-1),[800,0]);
  assert.equal(p.rows.at(-1).volumeMove,0);
});

test('pressure-only ramp uses final pressure in the one-step MC decision',async()=>{
  const options={ensemble:'npt',steps:1,barostatInterval:1,volumeStep:2,pressureGPa:1000};
  const ramp=await run({...options,endPressure:-1000});
  const final=await run({...options,pressureGPa:-1000}),start=await run(options);
  assert.deepEqual(ramp.series,final.series);
  assert.notEqual(ramp.summaries[0].points[1].volumeMove,start.summaries[0].points[1].volumeMove);
  assert.deepEqual(targets(await roundtrip(ramp)),[[300,1000],[300,-1000]]);
});

test('Langevin and constrained NVT use the target of each step, including both RATTLE half-kicks',async()=>{
  for(const opts of [{},{fixed:'1 x'}]){
    const single={...opts,steps:1,temperature:150};
    const ramp=await run({...single,endTemperature:900}),final=await run({...single,temperature:900});
    assert.deepEqual(ramp.series,final.series);
    assert.notDeepEqual(ramp.series,(await run(single)).series);
    const p=await roundtrip(await run({...opts,steps:3,temperature:900,endTemperature:150}));
    assert.deepEqual(targets(p),[[900,null],[650,null],[400,null],[150,null]]);
    assert.ok(Math.abs(p.rows[0].temperature-175)<1e-9);
    if(opts.fixed){
      assert.equal(p.settings.integrator,'rattle');
      assert.ok(p.rows.every(r=>r.frame.atoms[0].position[0]===0&&r.frame.atoms[0].velocity[0]===0));
    }
  }
});

test('imported velocities are preserved and do not depend on the first thermostat target',async()=>{
  const f={...frame,velocityUnit:'angstrom/fs',atoms:frame.atoms.map((a,i)=>({...a,velocity:[i?.001:-.001,0,0]}))};
  const opts={...base,start:'velocities',initialK:NaN,steps:2,temperature:700,endTemperature:200};
  const p=await roundtrip(await run(opts,f),f);
  assert.equal(dynamicsPlan(opts).drawK,null);
  assert.ok(!('initialK' in p.settings)&&!('Sampling temperature' in summary(p.settings)));
  assert.deepEqual(p.rows[0].frame.atoms.map(a=>a.velocity),f.atoms.map(a=>a.velocity));
  assert.deepEqual(targets(p),[[700,null],[450,null],[200,null]]);
});
