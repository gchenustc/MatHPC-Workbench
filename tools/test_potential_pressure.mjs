import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readTask} from '../web/structure/potential-tasks.mjs';
import {runPotentialTask} from '../web/structure/potential-engine.mjs';
import {attachEOS} from '../web/structure/potential-pressure.mjs';
import {resultFromRun,openResult,resultArchive,resultTables} from '../web/structure/potential-results.mjs';
import {chartOptions,primaryCurve,makeCurve} from '../web/structure/potential-curves.mjs';
import {potentialReport} from '../web/structure/potential-report.mjs';
import {eosValue} from '../web/structure/potential-eos.mjs';
import {pressureFactor} from '../web/structure/energy-calculator.mjs';
const periodic={units:'angstrom',pbc:[true,true,true],origin:[0,0,0],cell:[[4,0,0],[0,4,0],[0,0,4]],atoms:[{element:'Si',position:[0,0,0]}]};
const withSites=(element,n)=>({...periodic,
  atoms:Array.from({length:n},(_,i)=>({element,position:[i*2,0,0]}))});
function elastic(frame){
  const V=frame.cell[0][0]**3,delta=V-64;
  return {frame,modelId:'nep89',model:'Synthetic elastic fixture',modelDigest:'0'.repeat(64),energy:.005*delta**2,volume:V,pressure:-.01*delta*pressureFactor,minDistance:Math.cbrt(V),
    forces:frame.atoms.map(()=>[0,0,0]),stress:[0,1,2].map(i=>[0,1,2].map(j=>i===j?.01*delta:0))};
}
const read=(task,v={},frames=[periodic])=>readTask({task,model:'nep89',steps:50,points:3,endPressure:4,...v},frames[0],{frames});
test('batch ranks distinct formula units and boundaries separately, writes a self-contained archive',async()=>{
  const frames=[periodic,withSites('Si',2),withSites('C',1),{...withSites('Si',2),pbc:[false,false,false]}];
  const run=await runPotentialTask(periodic,read('batch',{},frames),{frames});
  const p=await openResult(await resultArchive(resultFromRun(run,periodic)));
  const ranking=p.tables.ranking.rows;
  assert.equal(ranking.length,4);assert.equal(new Set(ranking.map(row=>row[2])).size,3);
  assert.equal(ranking[0][6],0);assert.equal(ranking[0][7],1);
  assert.equal(ranking[0][2],ranking[1][2]);assert.ok(ranking[1][6]>=0);
});
test('load and unload retain both branches, static pressure and image coordination',async()=>{
  const run=await runPotentialTask(periodic,read('cycle',{cutoff:4.1,stressTolerance:.001}),{evaluate:elastic});
  const rows=run.tables.lattice.rows;
  assert.deepEqual(rows.map(r=>r[1]),[0,2,4,2,0]);
  assert.deepEqual(rows.map(r=>r[3]),[1,1,1,-1,-1]);
  assert.ok(rows[2][4]<rows[0][4]);
  for(const row of rows){
    assert.equal(row.at(-1),1);assert.equal(row[13],6);
    assert.ok(Math.abs(row[11]-row[1])<.001);
  }
});
async function ramp(options){
  const run=await runPotentialTask(periodic,read('pressure',options),{evaluate:elastic});
  return openResult(await resultArchive(resultFromRun(run,periodic)));
}
function volumeChart(p){
  const ui={tr:(_,en)=>en},t=resultTables(p),opts=chartOptions(ui,p,t),key=primaryCurve(p,opts);
  return makeCurve(ui,p,t,opts.find(o=>o.key===key),0);
}
test('descending grids are unloading in new output and legacy plots without rewriting old observations',async()=>{
  const p=await ramp({startPressure:4,endPressure:0,stressTolerance:.001});
  const {curves}=volumeChart(p);
  assert.equal(curves.length,1);assert.deepEqual(curves[0].x,[4,2,0]);
  assert.match(curves[0].label,/Unloading/);
  assert.deepEqual(p.tables.lattice.rows.map(r=>r[3]),[-1,-1,-1]);
  p.tables.lattice.rows.forEach(r=>{r[3]=1;});
  const old=await openResult(await resultArchive(p));
  assert.match(volumeChart(old).curves[0].label,/Unloading/);
  assert.match(potentialReport(old),/卸压/);
  assert.deepEqual(resultTables(old).lattice.rows.map(r=>r[3]),[-1,-1,-1]);
  assert.deepEqual(resultTables(old,{raw:true}).lattice.rows.map(r=>r[3]),[1,1,1]);
  assert.deepEqual(old.tables.lattice,p.tables.lattice);
});
test('unconverged pressure endpoints stay selectable as isolated observations in plots and reports',async()=>{
  const p=await ramp({steps:1,stressTolerance:.001});
  assert.deepEqual(p.tables.lattice.rows.map(r=>r.at(-1)),[1,0,0]);
  const {curves}=volumeChart(p);
  assert.deepEqual(curves.map(c=>c.refs),[[0],[1,2]]);
  assert.equal(curves[1].pointsOnly,true);assert.equal(curves[1].hollow,true);
  assert.match(curves[1].label,/unconverged/i);
  const report=potentialReport(p,{english:true}),figure=report.match(/<figure>[\s\S]*?<\/figure>/)[0];
  assert.match(figure,/unconverged/i);assert.equal((figure.match(/<circle /g)||[]).length,3);
  assert.doesNotMatch(figure,/<path d="M[^"]+L/);
  // An interior failure must break a series rather than bridging the gap.
  const q=await ramp({stressTolerance:.001});
  q.tables.lattice.rows[1][16]=0;
  assert.deepEqual(volumeChart(q).curves.map(c=>c.refs),[[0],[1],[2]]);
});
test('multi-phase and high-pressure comparisons are limited to identical stoichiometry',async()=>{
  for(const task of ['phases','screen']){
    assert.throws(()=>read(task));assert.throws(()=>read(task,{},[periodic,withSites('O',1)]));
    const frames=[periodic,withSites('Si',2)],s=read(task,{steps:1,pressureGPa:4},frames);
    const run=await runPotentialTask(periodic,s,{frames,evaluate:elastic});
    if(task==='phases'){
      assert.equal(run.tables.phases.rows.length,6);
      assert.equal(run.tables.phases.rows.at(-1)[8],null);
    }else assert.ok(run.tables.ranking.rows.every(r=>r[7]===null));
  }
});
test('real per-pressure relaxation and perturbed candidates preserve seed, order and initial positions',async()=>{
  const f=withSites('Si',2),frames=[f],prior=structuredClone(f);
  for(const task of ['pressure','search','phases','screen']){
    const input=['phases','screen'].includes(task)?[f,periodic]:frames;
    const cfg=read(task,{amplitude:.08,steps:1,seed:25,repeats:2},input);
    const run=await runPotentialTask(f,cfg,{frames:input}),p=resultFromRun(run,f);
    assert.equal((await openResult(await resultArchive(p))).rows.length,p.rows.length);
    if(task==='search'){
      assert.equal(run.series.length,3);
      assert.deepEqual(run.series,(await runPotentialTask(f,cfg,{frames})).series);
      assert.equal(p.settings.seed,25);
    }
    assert.deepEqual(f,prior);
  }
});
test('EOS fits use unshifted total energy, refuse out-of-range minima and round-trip real results',async()=>{
  for(const kind of ['birch','vinet']){
    const series=[56,60,64,68,72].map(volume=>({volume,...eosValue(volume,{v0:64,e0:-3,b0:90,bPrime:4},kind)}));
    const run=attachEOS({settings:{},series:[series],summaries:[{points:series}]},kind);
    assert.ok(Math.abs(run.tables.eos.rows[0][3]-90)<.001);
    assert.equal(run.tables.eos_curve.rows.length,101);
    const flat=series.map(r=>({...r,energy:0})),bad=attachEOS({settings:{},series:[flat],summaries:[{points:flat}]},kind);
    assert.equal(bad.tables.eos,undefined);
    assert.deepEqual(flat[0].warnings,['eos_unresolved']);
    const cfg=read('scan',{minPercent:80,maxPercent:120,points:5,eos:kind,externalGPa:5});
    const out=await runPotentialTask(periodic,cfg);
    assert.equal(resultFromRun(out,periodic).settings.eos,kind);
  }
});
