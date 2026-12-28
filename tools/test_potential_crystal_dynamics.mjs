// Material smoke tests of existing algorithms. These short trajectories
// check the integrator, not temperature equilibration or material accuracy.
import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {sourceFor} from '../web/structure/potential-sources.mjs';
import {runEvolution} from '../web/structure/energy-evolution.mjs';
import {protocolSettings,runProtocol} from '../web/structure/potential-dynamics.mjs';

const model='nep89',seed=31207,root=process.env.RDT_MODEL_FIXTURES;
const skip=(!root||!existsSync(join(root,sourceFor(model).fixture)))&&'Set RDT_MODEL_FIXTURES to a verified NEP89 fixture';
const initial={model,seed,temperature:300};
const a=5.431;
function cubic(element,lattice,diamond=false){
  const positions=[[0,0,0],[0,.5,.5],[.5,0,.5],[.5,.5,0]];
  if(diamond)positions.push(...positions.map(q=>q.map(x=>x+.25)));
  const atoms=[];
  for(let i=0;i<2;i++)for(let j=0;j<2;j++)for(let k=0;k<2;k++){
    for(const q of positions)atoms.push({element,id:atoms.length+1,
      position:q.map((x,d)=>(x+[i,j,k][d])*lattice)});
  }
  const L=2*lattice;
  return {units:'angstrom',origin:[0,0,0],cell:[[L,0,0],[0,L,0],[0,0,L]],pbc:[true,true,true],atoms};
}
function maxDelta(series,first=0){
  const e0=series[first].totalEnergy;
  return Math.max(...series.slice(first).map(x=>Math.abs(x.totalEnergy-e0)))*1000/64;
}
test('64-site diamond Si continues from NVT into NVE without a new velocity draw',{skip},async t=>{
  const frame=cubic('Si',a,true),dt=1;
  const settings=protocolSettings(frame,{...initial,task:'protocol',dt,tauFs:100,stages:[
    {ensemble:'nvt',temperature:300,endTemperature:300,steps:100},{ensemble:'nve',steps:200}]});
  const result=await runProtocol(frame,settings);
  const points=result.summaries[0].points,frames=result.series[0];
  assert.equal(points.length,301);
  assert.equal(points[100].stage,1);
  assert.equal(points[101].stage,2);
  assert.equal(points[101].targetTemperature,null);
  assert.equal(points.at(-1).timeFs,300);
  let pos=0,vel=0;
  for(let i=0;i<64;i++){
    const before=frames[100].frame.atoms[i],after=frames[101].frame.atoms[i];
    for(let d=0;d<3;d++){
      const h=.5*dt*.009648533212331001/28.085;
      const v=before.velocity[d]+h*before.force[d];
      pos=Math.max(pos,Math.abs(after.position[d]-(before.position[d]+dt*v)));
      vel=Math.max(vel,Math.abs(after.velocity[d]-(v+h*after.force[d])));
    }
  }
  const drift=maxDelta(points,100);
  t.diagnostic(JSON.stringify({pos,vel,drift_meVPerSite:drift,T100:points[100].temperature,T300:points[300].temperature}));
  assert.ok(pos<1e-10&&vel<1e-10);
  assert.ok(drift<.15);
});
test('64-site Si NVE energy deviations shrink at half step over the same 100 fs',{skip},async t=>{
  const run=dt=>runEvolution(cubic('Si',a,true),{...initial,mode:'nve',dt,steps:100/dt});
  const full=await run(1),half=await run(.5);
  assert.deepEqual(full.trajectory[0].atoms,half.trajectory[0].atoms);
  assert.equal(full.series.at(-1).timeFs,half.series.at(-1).timeFs);
  const e1=maxDelta(full.series),e2=maxDelta(half.series);
  t.diagnostic(JSON.stringify({dt1_meVPerSite:e1,dt05_meVPerSite:e2,ratio:e2/e1}));
  assert.ok(e2>0&&e2<.4*e1&&e1<.15);
});
test('32-site fcc Au NPT isotropic volume trials preserve shape and consistent pressure units',{skip},async t=>{
  const run=pressureGPa=>runEvolution(cubic('Au',4.078),{model,seed,mode:'npt',temperature:298.15,
    pressureGPa,steps:200,dt:.5,tauFs:100,barostatInterval:5,volumeStep:1});
  for(const p of [.0001,1]){
    const {series,predictions}=await run(p);
    const moves=series.filter(s=>s.volumeMove);
    assert.equal(moves.length,40);
    let last;
    for(const [i,s] of series.entries()){
      const {cell}=predictions[i].frame;
      const L=cell[0][0];
      assert.ok(L>0&&Math.abs(L**3-s.volume)<1e-7);
      for(let d=0;d<3;d++)assert.deepEqual(cell[d],[0,1,2].map(j=>j===d?L:0));
      if(i&&s.volumeMove!==1)assert.equal(s.volume,last);
      assert.ok(Math.abs(s.instantPressure-predictions[i].pressure-2*s.kineticEnergy*160.2176634/(3*s.volume))<1e-7);
      last=s.volume;
    }
    const accepts=moves.filter(s=>s.volumeMove===1).length;
    t.diagnostic(JSON.stringify({p,accepts,initialVolume:series[0].volume,finalVolume:last}));
    assert.ok(accepts>0&&accepts<moves.length);
  }
});
