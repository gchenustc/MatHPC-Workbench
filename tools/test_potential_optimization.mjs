import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readTask} from '../web/structure/potential-tasks.mjs';
import {runPotentialTask} from '../web/structure/potential-engine.mjs';
import {geometrySpace,internalMeasure} from '../web/structure/potential-constraints.mjs';
import {optimizerSettings,relaxGeometry} from '../web/structure/potential-optimization.mjs';
import {pressureFactor} from '../web/structure/energy-calculator.mjs';
import {dot,cross,sub,norm} from '../web/structure/periodic-distance.mjs';
import {resultFromRun,resultArchive,openResult} from '../web/structure/potential-results.mjs';

const atom=(x,y=0,z=0)=>({element:'Si',position:[x,y,z]});
const input={units:'angstrom',atoms:[atom(.5),atom(-1,.5)],pbc:[false,false,false]};
const periodic={units:'angstrom',atoms:[atom(0)],cell:[[4,0,0],[0,4,0],[0,0,4]],pbc:[true,true,true]};
const close=(a,b,eps=1e-6)=>assert.ok(Math.abs(a-b)<eps,a+' vs '+b);
const volume=f=>dot(f.cell[0],cross(f.cell[1],f.cell[2]));
function harmonic(frame){
  const forces=frame.atoms.map(a=>a.position.map(x=>-2*x)),energy=frame.atoms.reduce((v,a)=>v+dot(a.position,a.position),0);
  return {frame,forces,energy};
}
function bulk(frame){
  const V=volume(frame),v=V-64;
  return {frame,volume:V,energy:.005*v*v,forces:frame.atoms.map(()=>[0,0,0]),
    stress:[0,1,2].map(i=>[0,1,2].map(j=>i===j?.01*v:0))};
}
for(const optimizer of ['lbfgs','bfgs','fire','cg','descent','damped','plbfgs']){
  test(optimizer+' reaches a quadratic minimum and respects fixed Cartesian components',async()=>{
    const s=optimizerSettings(input,{optimizer,steps:250,tolerance:.0001,fixed:'1 x',maxStep:.2});
    const out=await relaxGeometry(input,s,{evaluate:harmonic});
    const r=out.series[0].at(-1);
    assert.equal(out.summaries[0].status,'converged');
    close(r.frame.atoms[0].position[0],.5);close(norm(r.forces[1]),0,.0001);
    close(input.atoms[1].position[0],-1);
  });
  for(const cellMode of ['volume','full','diagonal'])test(optimizer+' '+cellMode+' minimizes E+PV with positive compression',async()=>{
    const pressureGPa=.04*pressureFactor;
    const s=optimizerSettings(periodic,{optimizer,steps:120,cellMode,pressureGPa,stressTolerance:.0005});
    const out=await relaxGeometry(periodic,s,{evaluate:bulk});
    const series=out.summaries[0];
    assert.equal(series.status,'converged');
    assert.ok(series.points.slice(1).every((p,i)=>p.enthalpy<=series.points[i].enthalpy+1e-10));
    close(volume(out.series[0].at(-1).frame),60,.001);
  });
}
test('frozen lattice and Cartesian coordinates differ at finite strain',async()=>{
  const f={...periodic,atoms:[{...atom(1),movable:[false,false,false]}]};
  for(const lockBasis of ['cartesian','lattice']){
    const s=optimizerSettings(f,{cellMode:'volume',lockBasis,pressureGPa:-.04*pressureFactor,stressTolerance:.0001});
    const out=await relaxGeometry(f,s,{evaluate:bulk}),r=out.series[0].at(-1);
    close(volume(r.frame),68,.001);close(r.frame.atoms[0].position[0],lockBasis==='cartesian'?1:Math.cbrt(68)/4);
  }
});
test('simultaneous bond, angle and torsion targets, projection and convergence',async()=>{
  const f={...input,atoms:[atom(0),atom(1),atom(1,1),atom(1,1,1)]};
  const s=optimizerSettings(f,{fixed:'1',internalLocks:'1 2 = 1.2\n1 2 3 = 97\n1 2 3 4 = 72'});
  const out=await relaxGeometry(f,s,{evaluate:harmonic});
  for(const r of out.series[0]){
    const a=r.frame.atoms.map(a=>a.position);
    close(norm(a[0]),0);
    const d=a.slice(1).map((p,i)=>sub(p,a[i]));
    close(norm(d[0]),1.2);close(internalMeasure(d.slice(0,2)),97*Math.PI/180);close(internalMeasure(d),72*Math.PI/180);
  }
});
test('nearest periodic image is retained across the cell edge',()=>{
  const f={...periodic,atoms:[atom(.2),atom(3.8)]};
  const s=optimizerSettings(f,{internalLocks:'1 2',cellMode:'full'});
  close(s.locks[0].target,.4);
  const space=geometrySpace({...f,origin:[0,0,0]},s);
  const moved=space.satisfy({...f,origin:[0,0,0],atoms:[atom(.25),atom(3.75)]});
  close(moved.cell[0][0]-moved.atoms[1].position[0]+moved.atoms[0].position[0],.4);
});
test('rejects bad numbering, undefined or inconsistent constraints and non-periodic pressure',()=>{
  for(const values of [{fixed:'3'},{fixed:'1 yy'},{internalLocks:'2 2'},{internalLocks:'1 2 = -3'},{internalLocks:'1 2 = 1',fixed:'1-2'},
    {cellMode:'full'},{optimizer:'other'}])assert.throws(()=>optimizerSettings(input,values));
  assert.throws(()=>optimizerSettings({...input,atoms:[atom(0),atom(1),atom(2)]},{internalLocks:'1 2 3'}));
});
test('real NEP relaxation, pressure, provenance and complete result round trip',async()=>{
  const f={...periodic,cell:[[5.5,0,0],[0,5.5,0],[0,0,5.5]],atoms:[atom(0),atom(1.5,1.5,1.5)]};
  const s=readTask({task:'relax',model:'nep89',cellMode:'volume',pressureGPa:2,steps:3},f);
  const run=await runPotentialTask(f,s);
  assert.ok(run.series[0].length>1);
  const p=resultFromRun(run,f),decoded=await openResult(await resultArchive(p));
  assert.equal(decoded.settings.optimizer,'lbfgs');
  assert.equal(decoded.settings.pressureGPa,2);
  assert.equal(decoded.tables.relaxation.rows.length,run.series[0].length);
});

test('additional optimizers on distorted diamond Si preserve every accepted downhill step',async()=>{
  const f={...periodic,cell:[[0,2.715,2.715],[2.715,0,2.715],[2.715,2.715,0]],
    atoms:[atom(0),atom(1.4175,1.3575,1.3575)]};
  for(const optimizer of ['cg','descent','damped','plbfgs']){
    const s=readTask({task:'relax',model:'nep89',optimizer,steps:100,tolerance:.003,fixed:'1'},f);
    const run=await runPotentialTask(f,s);
    const rows=run.series[0];
    assert.ok(rows.length>1);
    assert.equal(run.summaries[0].status,'converged',optimizer);
    assert.ok(rows.slice(1).every((r,i)=>r.energy<=rows[i].energy+1e-10));
    assert.deepEqual(rows.at(-1).frame.atoms[0].position,[0,0,0]);
    const p=await openResult(await resultArchive(resultFromRun(run,f)));
    assert.equal(p.settings.optimizer,optimizer);
  }
});
