import test from 'node:test';
import assert from 'node:assert/strict';
import {det3} from '../web/structure/lattice-geometry.mjs';
import {pressureFactor,potentials} from '../web/structure/energy-calculator.mjs';
import {methodSettings,runStudy} from '../web/structure/potential-research.mjs';
import {resultFromRun,resultArchive,openResult} from '../web/structure/potential-results.mjs';
import {resultFacts} from '../web/structure/potential-insights.mjs';

const crystal=()=>({units:'angstrom',origin:[-.4,.7,1.2],cell:[[5.4,0,0],[.4,5.8,.1],[.2,-.4,6.1]],
  pbc:[true,true,true],atoms:[[.4,1.3,1.7],[2.1,2.5,2.9]].map((position,i)=>({id:12-i,position,element:'Si'}))});
const model='nep89';
function harmonic(frame){
  // E = 1/2 |r2-r1|² + b V. Force on atom 2 is -r, tensile stress rr^T/V+bI.
  const m=potentials[model],r=frame.atoms[1].position.map((x,i)=>x-frame.atoms[0].position[i]);
  const volume=Math.abs(det3(frame.cell)),b=.028;
  const stress=r.map((x,i)=>r.map((y,j)=>x*y/volume+Number(i===j)*b));
  const pressure=-pressureFactor*stress.reduce((sum,a,i)=>sum+a[i],0)/3;
  return {modelId:model,model:m.name,modelDigest:m.digest,frame,energy:r.reduce((s,x)=>s+x*x/2,b*volume),
    forces:[r,r.map(x=>-x)],volume,stress,pressure};
}
const make=(f,v)=>methodSettings(f,{task:'derivativeCheck',model,...v});
const check=async(f,v={},evaluate=harmonic)=>{
  const result=await runStudy(f,make(f,v),{evaluate});
  const packet=resultFromRun(result,f);
  const saved=await openResult(await resultArchive(packet));
  assert.deepEqual(saved.tables,packet.tables);
  return saved;
};
test('triclinic, nonzero origin, 37 energy calls and no mutation, includes all shear components',async()=>{
  const f=crystal(),copy=structuredClone(f);
  let calls=0;
  const p=await check(f,{site:2},frame=>{calls++;return harmonic(frame);});
  assert.equal(calls,37);assert.deepEqual(f,copy);assert.equal(p.rows.length,1);
  assert.equal(p.tables.stress_derivatives.rows.length,6);
  assert.equal(p.tables.force_derivatives.rows.length,3);
  for(const t of Object.values(p.tables)){
    for(const row of t.rows){
      assert.ok(row[5]<1e-9&&row[6]<1e-9,JSON.stringify(row));
      assert.deepEqual(row.slice(7,9),[0,0]);
      assert.equal(row.length,13);
    }
  }
  assert.ok(p.tables.force_derivatives.rows[0][2]<0);
  assert.ok(p.tables.stress_derivatives.rows[3][2]>0);
  assert.ok(resultFacts(p,0,(z,e)=>e).some(([label])=>label.includes('Atom #2')));
});
test('wrong force sign, stress asymmetry and sensitivity to step size are distinguished',async()=>{
  const f=crystal();
  const reversed=await check(f,{site:2,axes:'x'},frame=>{
    const r=harmonic(frame);
    r.forces[1][0]*=-1;
    return r;
  });
  await assert.rejects(check(f,{inspect:'stress'},frame=>{
    const r=harmonic(frame);r.stress[1][0]+=.2;return r;
  }),/不对称/);
  assert.ok(reversed.rows[0].warnings.includes('derivativeMismatch'));
  assert.ok(!reversed.rows[0].warnings.includes('derivativeStep'));
  assert.deepEqual(reversed.tables.force_derivatives.rows[0].slice(7,9),[1,0]);
  const jump=await check(f,{inspect:'forces',axes:'x'},frame=>{
    const r=harmonic(frame);
    if(frame.atoms[0].position[0]>.404)r.energy+=.01;
    return r;
  });
  assert.ok(!jump.rows[0].warnings.includes('derivativeMismatch'));
  assert.ok(jump.rows[0].warnings.includes('derivativeStep'));
  assert.deepEqual(jump.tables.force_derivatives.rows[0].slice(7,9),[0,1]);
});
test('invalid site/step, partial periodicity, missing stress and cancellation',async()=>{
  const f=crystal();
  for(const patch of [{site:3},{site:0},{site:1.5},{strain:NaN},{delta:0},{forceTolerance:-1},{axes:'xy'}])
    assert.throws(()=>make(f,patch));
  const s=make(f,{inspect:'stress',site:0,delta:0});
  assert.equal(s.site,undefined);
  await assert.rejects(runStudy(f,s,{evaluate:frame=>({...harmonic(frame),stress:null})}),/应力/);
  f.pbc[2]=false;
  assert.throws(()=>make(f,{}),/仅力/);
  const v=make(f,{inspect:'forces',strain:-1});
  assert.equal(v.strain,undefined);
  const ctl=new AbortController();let calls=0;
  await assert.rejects(runStudy(f,v,{signal:ctl.signal,evaluate:frame=>{
    if(++calls===3)ctl.abort();return harmonic(frame);
  }}),{name:'AbortError'});
  assert.equal(calls,3);
});
test('real NEP89, repeat with changed displacement and strain', {skip:!process.env.RDT_MODEL_FIXTURES&&'requires NEP89'},async t=>{
  for(const h of [.005,.0025]){
    const f=crystal(),v=make(f,{delta:h,strain:h/5});
    const p=await openResult(await resultArchive(resultFromRun(await runStudy(f,v),f)));
    const peak=table=>Math.max(...p.tables[table].rows.map(row=>row[5]));
    const force=peak('force_derivatives'),stress=peak('stress_derivatives');
    t.diagnostic(JSON.stringify({h,force,stress}));
    assert.ok(force<.02&&stress<.2);
  }
});
