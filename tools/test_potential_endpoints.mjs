import test from 'node:test';
import assert from 'node:assert/strict';
import {calculate,potentials,pressureFactor} from '../web/structure/energy-calculator.mjs';
import {runStudy,methodSettings} from '../web/structure/potential-research.mjs';
import {modelSlots} from '../web/structure/potential-model-match.mjs';
import {resultArchive,resultFromRun,openResult} from '../web/structure/potential-results.mjs';

const diag=a=>[[a,0,0],[0,a,0],[0,0,a]];
const f={units:'angstrom',pbc:[true,true,true],cell:diag(5),atoms:[
  {element:'Si',id:1,position:[.6,1,1]},{element:'Si',id:2,position:[2.8,1,1]}]};
const input=(v={},frame=f)=>methodSettings(frame,{model:'nep89',task:'endpointCheck',tolerance:1e-5,...v});
const near=(a,b,tol=1e-7)=>assert.ok(Math.abs(a-b)<tol,a+' != '+b);
const target={nep89:2,mattersim:2.3,ms5:2.4};
const harm=(offset={},load=0)=>(frame,{model:id})=>{
  const [x,y]=frame.atoms.map(a=>a.position[0]),g=(y-x)-target[id];
  const volume=frame.cell[0][0]*frame.cell[1][1]*frame.cell[2][2];
  return {frame,modelId:id,model:potentials[id].name,modelDigest:potentials[id].digest,
    forces:[[g,0,0],[-g,0,0]],energy:.5*g*g+(offset[id]??0),volume,pressure:load,
    stress:diag(-load/pressureFactor),warnings:[]};
};
const perform=async(s,evaluate=harm())=>{
  const p=resultFromRun(await runStudy(f,s,{evaluate}),f);
  return openResult(await resultArchive(p));
};
test('every row recomputes every endpoint and its own start. Independent energy offsets leave ranks and force flags unchanged',async()=>{
  const s=input({third:'ms5'});
  assert.deepEqual(modelSlots(s),['model','partner','third']);
  const p=await perform(s),q=await perform(s,harm({nep89:250,ms5:-900,mattersim:710}));
  assert.equal(p.segments.length,6);
  assert.equal(p.tables.endpoint_checks.rows.length,12);
  for(const [i,r] of p.tables.endpoint_checks.rows.entries()){
    const shifted=q.tables.endpoint_checks.rows[i],model=p.models[r[1]-1].id;
    assert.equal(p.rows[r[0]].modelId,model);
    assert.equal(r[9],shifted[9]);assert.equal(r[9],+(r[1]===r[2]));
    assert.equal(r[8],r[9]);assert.equal(r[7],null);near(r[4],shifted[4]);
    const delta=(r[2]?target[p.models[r[2]-1].id]:2.2)-target[model];
    near(r[4],250*(delta**2-(2.2-target[model])**2),.002);
    near(r[5],Math.abs(delta),1e-5);
    const geometry=r[2]?p.segments[3+r[2]-1]:null;
    if(geometry)assert.deepEqual(p.rows[r[0]].frame,p.rows[geometry.start+geometry.count-1].frame);
  }
  assert.ok(p.rows[0].warnings.includes('crossResidual'));
  assert.ok(!p.rows[0].warnings.includes('crossUnfinished'));
});
test('failed convergence remains visible, pressure is projected on free strains, hidden pressure cannot affect fixed cells',async()=>{
  const p=await perform(input({cellMode:'volume',pressureGPa:5,steps:1}),harm({},2));
  assert.ok(p.rows[0].warnings.includes('crossUnfinished'));
  for(const r of p.tables.endpoint_checks.rows){
    near(r[7],3);near(r[4],r[10]+r[11]);assert.equal(r[8],0);
    if(r[2])assert.equal(r[3],0);
  }
  assert.ok(p.tables.endpoint_checks.rows.some(r=>r[11]<0));
  const s=input({cellMode:'fixed',pressureGPa:NaN,stressTolerance:NaN,tieMeV:100});
  assert.equal(s.pressureGPa,undefined);
  const tie=await perform(s);assert.ok(tie.tables.endpoint_checks.rows.every(r=>r[9]===1));
});
test('duplicate slots, constrained sites and excess budgets are rejected before calculating',async()=>{
  for(const x of [{partner:'nep89'},{third:'mattersim'},{third:'invalid'},{optimizer:'bad'},{steps:501},{tieMeV:-1}])
    assert.throws(()=>input(x));
  assert.throws(()=>input({},{...f,atoms:[{...f.atoms[0],movable:[false,true,true]},f.atoms[1]]}));
  const ctrl=new AbortController();ctrl.abort();
  await assert.rejects(runStudy(f,input(),{signal:ctrl.signal,evaluate:harm()}),e=>e.name==='AbortError');
});
test('two installed models relax and independently reproduce each row of a distorted two-site Si cell',
  {skip:!process.env.RDT_MODEL_FIXTURES&&'NEP89 and MatterSim'},async t=>{
    const s=input({steps:10,tolerance:.03});
    const packet=await perform(s,calculate);
    const rows=packet.tables.endpoint_checks.rows;
    for(const r of rows){
      const stored=packet.rows[r[0]],model=stored.modelId;
      const independent=await calculate(stored.frame,{model});
      near(stored.energy,independent.energy,1e-6);
      near(r[5],Math.max(...independent.forces.map(v=>Math.hypot(...v))),1e-6);
      if(!r[2])assert.equal(r[4],0);
    }
    for(const seg of packet.segments.slice(2))assert.ok(seg.count>=2);
    t.diagnostic(JSON.stringify({states:packet.segments.slice(2).map(seg=>[seg.status,seg.count]),
      changes_meV_atom:rows.map(r=>r[4]),force:rows.map(r=>r[5])}));
});
