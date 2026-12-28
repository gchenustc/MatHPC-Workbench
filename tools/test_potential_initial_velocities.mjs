import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {runEvolution} from '../web/structure/energy-evolution.mjs';
import {atomicWeight} from '../web/structure/atomic-weights.mjs';
import {sourceFor} from '../web/structure/potential-sources.mjs';

const model='nep89',root=process.env.RDT_MODEL_FIXTURES;
const skip=(!root||!existsSync(join(root,sourceFor(model).fixture)))&&'Set RDT_MODEL_FIXTURES to a verified NEP89 fixture';
const a=5.431;
const q=[[0,0,0],[0,.5,.5],[.5,0,.5],[.5,.5,0],
  [.25,.25,.25],[.25,.75,.75],[.75,.25,.75],[.75,.75,.25]];
const frame={units:'angstrom',origin:[0,0,0],pbc:[true,true,true],cell:[[a,0,0],[0,a,0],[0,0,a]],
  atoms:q.map((p,i)=>({id:i+1,element:'Si',position:p.map(x=>x*a)}))};
const input=(mode,extra={})=>({model,mode,steps:2,dt:.1,temperature:300,tauFs:100,seed:23,...extra});
const given=frame.atoms.map((_,i)=>[.08+.01*i,-.03+.002*i,.015-.001*i]);
const withVelocities={...frame,velocityUnit:'angstrom/fs',atoms:frame.atoms.map((atom,i)=>({...atom,velocity:given[i]}))};
const accel=.009648533212331001;
function kinetic(velocities){
  return velocities.reduce((sum,v,i)=>sum+.5*atomicWeight.get('Si')*v.reduce((q,x)=>q+x*x,0)/accel,0);
}
function velocities(result){return result.trajectory[0].atoms.map(atom=>atom.velocity);}
function close(a,b,tol=1e-12){assert.ok(Math.abs(a-b)<=tol,`${a} differs from ${b}`);}
function closeVectors(a,b){assert.equal(a.length,b.length);a.forEach((row,i)=>row.forEach((x,j)=>close(x,b[i][j])));}

for(const mode of ['nve','nvt'])test(`${mode} begins from imported velocities without temperature rescaling`,{skip},async()=>{
  await assert.rejects(runEvolution(frame,input(mode,{start:'velocities',payload:{frame:withVelocities}})),
    /质心|center.of.mass/i);
  const mass=atomicWeight.get('Si'),mean=given[0].map((_,k)=>given.reduce((sum,v)=>sum+mass*v[k],0)/(mass*given.length));
  const driftRemoved=given.map(v=>v.map((x,k)=>x-mean[k]));
  const result=await runEvolution(frame,input(mode,{start:'velocities',removeDrift:true,payload:{frame:withVelocities}}));
  closeVectors(velocities(result),driftRemoved);
  close(result.series[0].kineticEnergy,kinetic(driftRemoved));
  assert.equal(Object.hasOwn(result.settings,'payload'),false);
  assert.equal(result.settings.start,'velocities');
  const fresh=await runEvolution(frame,input(mode));
  assert.notDeepEqual(velocities(fresh),given);
});

test('removeDrift subtracts only the mass-weighted centre-of-mass velocity',{skip},async()=>{
  const result=await runEvolution(frame,input('nve',{start:'velocities',removeDrift:true,payload:{frame:withVelocities}}));
  const mass=atomicWeight.get('Si'),mean=given[0].map((_,k)=>given.reduce((sum,v)=>sum+mass*v[k],0)/(mass*given.length));
  const expected=given.map(v=>v.map((x,k)=>x-mean[k]));
  closeVectors(velocities(result),expected);
  for(let k=0;k<3;k++)close(velocities(result).reduce((sum,v)=>sum+mass*v[k],0),0,1e-12);
  close(result.series[0].kineticEnergy,kinetic(expected));
  assert.equal(result.settings.removeDrift,true);
  assert.equal(Object.hasOwn(result.settings,'payload'),false);
  assert.equal(result.settings.start,'velocities');
});

import {readTask} from '../web/structure/potential-tasks.mjs';
import {runPotentialTask} from '../web/structure/potential-engine.mjs';
import {resultFromRun,openResult,resultArchive} from '../web/structure/potential-results.mjs';
import {outputStructure} from '../web/structure/potential-output.mjs';
import {potentialInputFrame} from '../web/structure/potential-structure-io.mjs';

const balanced={...frame,velocityUnit:'angstrom/fs',atoms:frame.atoms.map((a,i)=>({...a,velocity:[i%2?.003:-.003,0,0]}))};
const read=(f,opts)=>readTask({task:'md',model,start:'velocities',ensemble:'nve',dt:.1,temperature:300,tauFs:100,seed:23,steps:2,...opts},f);
const reopened=async(f,s)=>{
  const run=await runPotentialTask(frame,s);
  return openResult(new Uint8Array(await (await resultArchive(resultFromRun(run,f))).arrayBuffer()));
};
test('real NPT, successive temperatures and RATTLE use the supplied initial velocity and preserve it through an archive', {skip},async()=>{
  const anneal={task:'anneal',peakTemperature:400,endTemperature:300,holdSteps:1,coolSteps:2};
  // The test helper defaults to isolated MD. A programmed bath must be explicit.
  assert.throws(()=>read(balanced,{...anneal,ensemble:'nve'}));
  for(const opts of [{ensemble:'npt',pressureGPa:0,barostatInterval:1,volumeStep:.5},
    {...anneal,ensemble:'nvt'},
    {...anneal,ensemble:'npt',pressureGPa:0,barostatInterval:1,volumeStep:.5},
    {rules:[{kind:'distance',ids:[1,5]}]}]){
    const p=await reopened(balanced,read(balanced,opts));
    if(opts.task==='anneal')assert.deepEqual(p.settings.stages.map(s=>s.mode),Array(3).fill(opts.ensemble));
    closeVectors(p.rows[0].frame.atoms.map(a=>a.velocity),balanced.atoms.map(a=>a.velocity));
    assert.equal(p.settings.start,'velocities');
    assert.ok(!p.settings.payload);
    const {name,text}=outputStructure(p,p.rows.length-1,{level:'custom',format:'poscar'});
    const next=potentialInputFrame(name,text).frame;
    closeVectors(next.atoms.map(a=>a.velocity),p.rows.at(-1).frame.atoms.map(a=>a.velocity));
  }
  assert.throws(()=>read(balanced,{rules:[{kind:'position',ids:[1]}]}),/约束/);
  assert.throws(()=>read(frame,{}),/速度/);
  const altered=structuredClone(frame);
  altered.atoms[0].position[0]+=.01;
  await assert.rejects(()=>runPotentialTask(altered,read(balanced,{})),/不匹配/);
});
test('research ensemble starts with file velocities, permits explicit drift removal and continues from checkpoint', {skip},async()=>{
  const opts={task:'ensembleRun',equilibration:0,saveEvery:1};
  const settings=read(balanced,opts);
  const p=await reopened(balanced,settings);
  closeVectors(p.rows[0].frame.atoms.map(a=>a.velocity),balanced.atoms.map(a=>a.velocity));
  const resume=readTask({task:'ensembleRun',model,start:'resume',steps:2,saveEvery:1},p.rows.at(-1).frame,{packet:p});
  const second=await runPotentialTask(p.rows.at(-1).frame,resume);
  closeVectors(second.series[0][0].frame.atoms.map(a=>a.velocity),p.rows.at(-1).frame.atoms.map(a=>a.velocity));
  assert.throws(()=>read(withVelocities,opts),/质心/);
  assert.equal(read(withVelocities,{...opts,removeDrift:true}).removeDrift,true);
});
