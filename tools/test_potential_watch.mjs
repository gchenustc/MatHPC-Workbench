import test from 'node:test';
import assert from 'node:assert/strict';
import {calculate,potentials} from '../web/structure/energy-calculator.mjs';
import {methodSettings,runStudy} from '../web/structure/potential-research.mjs';
import {resultFromRun,resultArchive,openResult} from '../web/structure/potential-results.mjs';

const f={units:'angstrom',pbc:[true,true,true],cell:[[5,0,0],[0,5,0],[0,0,5]],atoms:[
  {element:'Si',id:17,position:[.6,1,1]},{element:'Si',id:4,position:[2.8,1,1]}]};
const input=(v={},frame=f)=>methodSettings(frame,{task:'trajectoryWatch',model:'nep89',ensemble:'nve',
  dt:.3,steps:11,seed:42,initialK:200,saveEvery:4,watchEvery:3,...v});
const zero=(frame,{model})=>({modelId:model,modelDigest:potentials[model].digest,model:potentials[model].name,
  frame,energy:model==='nep89'?1:-500,forces:[[0,0,0],[0,0,0]],warnings:[]});
const simulate=async (s,opts={},frame=f)=>openResult(await resultArchive(resultFromRun(
    await runStudy(frame,s,{evaluate:zero,...opts}),frame)));
function mainTrace(packet){return packet.rows.filter(r=>r.segment===0);}
const near=(a,b,t=1e-10)=>assert.ok(Math.abs(a-b)<=t,a+' != '+b);
test('retains the union of intervals, equilibration and endpoints, separates all check snapshots with the same velocities',async()=>{
  const q=await simulate(input({third:'ms5',equilibration:5}));
  assert.equal(q.segments.length,3);
  assert.deepEqual(mainTrace(q).map(x=>x.step),[0,3,4,5,6,8,9,11]);
  assert.deepEqual(q.tables.ensemble_stats.rows[0].slice(0,3),[6,11,6]);
  const rows=q.tables.watch_forces.rows;
  assert.deepEqual(rows.map(r=>r[1]),[0,0,3,3,6,6,9,9,11,11]);
  assert.equal(rows.filter(r=>r[10]).length,0);
  assert.equal(rows.filter(r=>r[11]).length,1);
  assert.equal(q.settings.checkpoint,undefined);
  for(const [i,step,time,m,j,site,max,rms] of rows){
    const a=q.rows[i],b=q.rows[j];
    assert.equal(a.step,step);assert.equal(b.step,step);
    assert.equal(b.timeFs,time);assert.equal(b.segment,m-1);
    assert.deepEqual(a.frame,b.frame);assert.equal(a.modelId,'nep89');
    assert.equal(b.modelId,m===2?'mattersim':'ms5');
    assert.equal(site,1);assert.equal(max,0);assert.equal(rms,0);
    assert.equal(b.kineticEnergy,null);
    assert.equal(b.totalEnergy,null);
  }
});
test('vector norm peak, site, strict alert threshold, first simultaneous alerts and later peak are independent',async()=>{
  const counts={nep89:0,mattersim:0,ms5:0};
  function evaluate(frame,{model}){
    const r=zero(frame,{model}),i=counts[model]++;
    if(model==='mattersim')r.forces[1]=[3,4,0].map(v=>v*[1,2,6,1,2][i]);
    if(model==='ms5')r.forces[0]=[0,0,[0,11,30,5,13][i]];
    return r;
  }
  const q=await simulate(input({third:'ms5',warnForce:5}),{evaluate});
  assert.deepEqual(counts,{nep89:12,mattersim:5,ms5:5});
  const r=q.tables.watch_forces.rows;
  assert.equal(r[0][9],0);
  assert.deepEqual(r.filter(a=>a[10]).map(a=>a.slice(1,4)),[[3,3*.3,3]]);
  assert.deepEqual(r.filter(a=>a[11]).map(a=>[a[1],a[3]]),[[6,2]]);
  assert.equal(r[4][5],2);near(r[4][6],30);near(r[4][7],30/Math.sqrt(2));
  assert.deepEqual(r[4].slice(-3),[18,24,0]);
  assert.ok(q.rows[r[3][0]].warnings.includes('watchAlert'));
});
test('observer writes cannot alter NVE, NVT or MC NPT, and independent frame stride does not alter any common step',async()=>{
  for(const ensemble of ['nve','nvt','npt']){
    const controls={ensemble,saveEvery:1,barostatInterval:2};
    const baseline=await simulate(input({task:'ensembleRun',...controls}));
    for(const watchEvery of [2,7,99]){
      const q=await simulate(input({...controls,watchEvery}),{evaluate:(frame,o)=>{
        if(o.model!=='nep89'){frame.atoms[0].position[0]=999;frame.cell[1][1]=999;frame.atoms[1].velocity[0]=999;}
        return zero(frame,o);
      }});
      const fields=({warnings,...row})=>row;
      assert.deepEqual(mainTrace(q).map(fields),baseline.rows.map(fields));
      assert.deepEqual(q.tables.ensemble_trace,baseline.tables.ensemble_trace);
      assert.deepEqual(q.tables.ensemble_stats,baseline.tables.ensemble_stats);
      assert.ok(q.rows.every(r=>r.frame.atoms[0].position[0]!==999));
    }
  }
});
test('initial velocity, unrecoverable settings and failed or cancelled evaluations fail closed',async()=>{
  assert.throws(()=>input({start:'velocities'}));
  const v=structuredClone(f);
  v.atoms.forEach((a,i)=>a.velocity=[i ? .001 : -.001,0,0]);
  const q=await simulate(input({start:'velocities'},v),{},v);
  assert.equal(q.rows[0].frame.atoms[0].velocity[0],-.001);
  for(const options of [{partner:'nep89'},{watchEvery:0},{watchEvery:1.5},{warnForce:-1},{warnForce:NaN},
    {start:'resume'},{steps:100000,saveEvery:100000,watchEvery:1}]){
    assert.throws(()=>input(options));
  }
  await assert.rejects(simulate(input(),{evaluate:(frame,o)=>o.model==='nep89'?zero(frame,o):{...zero(frame,o),forces:[[NaN,0,0]]}}));
  const c=new AbortController();
  await assert.rejects(simulate(input(),{signal:c.signal,evaluate:(frame,o)=>{
    if(o.model!=='nep89')c.abort();
    return zero(frame,o);
  }}),e=>e.name==='AbortError');
});
test('installed NEP89 plus MatterSim, NVE primary is identical at two different check intervals',
  {skip:!process.env.RDT_MODEL_FIXTURES&&'NEP89 and MatterSim'},async t=>{
    const baseline=await simulate(input({task:'ensembleRun',saveEvery:1}),{evaluate:calculate});
    for(const watchEvery of [2,5]){
      const p=await simulate(input({watchEvery,saveEvery:1,warnForce:.01}),{evaluate:calculate});
      const fields=({frame,forces,energy,temperature,energyDrift})=>({frame,forces,energy,temperature,energyDrift});
      assert.deepEqual(mainTrace(p).map(fields),baseline.rows.map(fields));
      const rows=p.tables.watch_forces.rows;
      for(const [i,,,,j,site,max] of rows){
        const predicted=await calculate(p.rows[i].frame,{model:'mattersim'});
        const diff=predicted.forces.map((v,k)=>Math.hypot(...v.map((a,ax)=>a-p.rows[i].forces[k][ax])));
        near(max,Math.max(...diff),1e-6);near(max,diff[site-1],1e-6);
        assert.deepEqual(p.rows[j].frame,p.rows[i].frame);
      }
      t.diagnostic(JSON.stringify({watchEvery,steps:rows.map(r=>r[1]),peak:rows.find(r=>r[11])?.slice(5,7)}));
    }
});
