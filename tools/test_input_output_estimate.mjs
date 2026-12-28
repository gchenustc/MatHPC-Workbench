import test from 'node:test';
import assert from 'node:assert/strict';
import {estimateInputOutput as estimate,byteRange} from '../web/structure/input-output-estimate.mjs';
import {defaultCp2kOptions,buildCp2kInput} from '../web/structure/cp2k-builder.mjs';
import {cp2kMdStages} from '../web/structure/cp2k-md-stages.mjs';
import {vaspMdSampling} from '../web/structure/vasp-md-sampling.mjs';
import {vaspDefaults,buildVaspProject} from '../web/structure/vasp-project.mjs';
import {lammpsDefaults,buildLammpsProject} from '../web/structure/lammps-project.mjs';
import {newWorkflow,makeStage} from '../web/structure/lammps-workflow.mjs';

const f={cell:[[6,0,0],[0,6,0],[0,0,6]],origin:[0,0,0],pbc:[true,true,true],units:'angstrom',
  atoms:[[1,1,1],[1.77,1,1]].map((position,i)=>({id:i+1,position,element:'H',mass:1.008}))};
const cp=patch=>{
  const options={...defaultCp2kOptions(f,'h2'),run:'MD',steps:5,timestep:.25,stride:2,ensemble:'NVE',
    printForce:true,printVelocity:true,printEnergy:true,printCell:true,temperature:15,cutoff:220,...patch};
  return estimate('cp2k',buildCp2kInput(f,options),2,options);
};
const lm=patch=>buildLammpsProject(f,{...lammpsDefaults('nve','metal'),
  steps:5,thermo:2,dump:2,temperature:30,dt:.00001,...patch});
const va=additional=>estimate('vasp',buildVaspProject(f,{...vaspDefaults('nve'),meshMode:'manual',
  mesh:[1,1,1],nsw:5,dt:.25,temperature:15,additional}),2);
const inRange=({low,high},bytes)=>assert.ok(low<=bytes&&bytes<=high,JSON.stringify({low,high,bytes}));

// Observed sizes are for these two-atom synthetic runs only; not format guarantees.
test('CP2K 2026.2 FM energy/cell rows and XYZ frames at steps 0/2/4',()=>{
  const a=cp();
  assert.equal(a.rows.length,5);
  for(const r of a.rows){
    assert.equal(r.n,3);
    inRange(r,({CELL:904,ENERGY:524})[r.name]??600);
  }
  inRange(a,3228);
  assert.ok(cp({stride:1}).high>a.high);
  const split=cp({printIntervals:{printVelocity:5,printCell:4},printForce:false});
  assert.equal(split.rows.find(x=>x.name==='VELOCITIES').n,2);
  assert.equal(split.rows.find(x=>x.name==='CELL').n,2);
  assert.equal(split.rows.find(x=>x.name==='FORCES'),undefined);
});
test('CP2K ignores binary, reports final-step-only requests and allows no schedule',()=>{
  const test=(stride,addLast,format='XMOL')=>estimate('cp2k',{outputSchedule:[
    {key:'TRAJECTORY',format,interval:stride,enabled:stride>0,addLast}]},20,{run:'MD',steps:9});
  assert.equal(test(1,true,'DCD'),null);
  assert.equal(test(0,false),null);
  assert.equal(test(0,true).rows[0].n,1);
  assert.equal(test(3,true).rows[0].n,4);
  assert.equal(test(2,true).rows[0].n,6);
  assert.equal(cp({run:'ENERGY'}),null);
});
test('LAMMPS 30Sep2026 trajectory and thermo use different final steps',()=>{
  const s=lm(),result=estimate('lammps',s,2);
  const [log,dump]=result.rows;
  assert.deepEqual([log.n,dump.n,dump.cols],[4,3,11]);
  inRange(dump,1076);
  assert.equal(estimate('lammps',s,1002).rows[0].high,log.high);
  assert.ok(estimate('lammps',s,1002).rows[1].low>dump.high);
  assert.equal(estimate('lammps',lm({dump:0}),2).rows.length,1);
  assert.equal(estimate('lammps',lm({restart:2}),2).rows.length,2);
});
test('workflow snapshots, non-aligned first step, stage end, and continuation scripts',()=>{
  const stages=['run0','nvt','nve'].map((k,i)=>({...makeStage(k),snapshot:i===0,steps:i===1?5:4,thermo:2,dump:i===0?0:2,checkpoint:i===1}));
  const s=buildLammpsProject(f,{version:'30Sep2026',workflow:{...newWorkflow(),stages}});
  const result=estimate('lammps',s,2);
  assert.deepEqual(result.rows.filter(r=>!r.records).map(x=>x.n),[1,3,3]);
  assert.deepEqual(result.rows.filter(r=>r.records).map(x=>x.n),[1,4,4]);
});
test('VASP 5.4.4 XDATCAR emits after NBLOCK, no initial image, no MLFF extrapolation',()=>{
  const r=va('NBLOCK = 2');
  assert.equal(r.rows[0].n,2);inRange(r,387);
  assert.equal(va('').rows[0].n,5);
  assert.equal(va('NBLOCK = 9').rows[0].n,1);
  assert.equal(estimate('vasp',{incar:'IBRION = 0\nNSW = 20\nML_LMLFF = .TRUE.'},2),null);
  assert.equal(estimate('vasp',{incar:'IBRION = 2\nNSW = 20'},2),null);
});
test('staged VASP uses NBLOCK of each emitted INCAR, with a separate XDATCAR header for each run',()=>{
  const plan=buildVaspProject(f,{job:'nvt',mdThermal:'rescale',nsw:4,temperature:300,mdEnd:600,dt:.1,
    mdInterval:2,mdStages:true,mdEquilibrate:3,mdSample:5,mdSampleMode:'nve'});
  const a=estimate('vasp',plan,2);
  assert.equal(a.stageCount,3);
  assert.deepEqual(a.rows.map(r=>[r.name,r.stage,r.stride,r.n]),[['XDATCAR',1,2,2],['XDATCAR',2,1,3],['XDATCAR',3,1,5]]);
  const parts=plan.md.stages.map(s=>estimate('vasp',{incar:plan.files.find(x=>x.name===s.name).text},2));
  for(const k of ['low','high'])assert.equal(a[k],parts.reduce((sum,b)=>sum+b[k],0));
  assert.equal(estimate('vasp',{...plan,files:plan.files.filter(f=>!f.name.includes('03-sample'))},2),null);
});
test('CP2K staged budget restarts EACH at zero, remains independent of the primary input and does not alter the manifest',()=>{
  const o={...defaultCp2kOptions(f,'pair'),run:'MD',steps:5,ensemble:'NVT',stride:2,printVelocity:true,printRestart:true};
  const p=cp2kMdStages(f,o,[{ensemble:'NVE',steps:3},{ensemble:'NVT',steps:4,temperature:450}]);
  const a=estimate('cp2k',p,2);
  assert.equal(a.stageCount,3);
  assert.deepEqual(a.rows.filter(r=>r.name==='VELOCITIES').map(r=>[r.stage,r.stride,r.n]),[[1,2,3],[2,2,2],[3,2,3]]);
  assert.equal(estimate('cp2k',buildCp2kInput(f,o),2,o).stageCount,undefined);
  assert.ok(!p.files.find(r=>r.name==='stages.json').text.includes('printSchedules'));
});
test('estimator is constant in trajectory length, without frame materialization',()=>{
  const v=estimate('lammps',{script:'dump t all custom 1 xyz id x y z\nrun 999999999'},1000000);
  assert.equal(v.rows[0].n,1000000000);
  assert.match(byteRange(v.low,v.high),/PiB/);
  assert.equal(estimate('lammps',null,1),null);
  assert.equal(estimate('vasp',{incar:'IBRION = 0\nNSW = 3'},0),null);
});

test('VASP estimates account for KBLOCK and remain independent of the displayed plan',()=>{
  const run=(nsw,n,k)=>estimate('vasp',{incar:'IBRION = 0\nNSW = '+nsw+'\nNBLOCK = '+n+'\nKBLOCK = '+k},2);
  for(const [nsw,n,k,frames] of [[7,2,2,2],[7,2,3,3],[6,2,2,2],[7,1,3,6],[7,2,4,3],[5,9,2,1],[8,3,2,2]]){
    const r=run(nsw,n,k);
    assert.equal(r.rows[0].n,frames,[nsw,n,k].join('/'));
    assert.equal(r.rows[0].stride,Math.min(nsw,n));
  }
  assert.ok(run(7,2,2).notes.some(([zh,en])=>zh.includes('分块')&&en.includes('5.4.4')));
  for(const bad of [0,-1,1.5,'2e2','*****'])assert.equal(run(5,2,bad),null);
  const p=buildVaspProject(f,{job:'nvt',mdThermal:'rescale',nsw:5,temperature:300,mdEnd:600,dt:0.15,
    mdInterval:2,mdStages:true,mdEquilibrate:3,mdSample:5,mdSampleMode:'nve'});
  const r=estimate('vasp',p,2);
  assert.deepEqual(r.rows.map(x=>x.n),[2,3,5]);
  assert.deepEqual(p.md.timing.stages.map(s=>[s.startFs,s.endFs,s.frames,s.firstFrame,s.lastFrame]),[
    [0,0.6,2,2,4],[0.6,1.05,3,1,3],[1.05,1.8,5,1,5]]);
  assert.equal(p.md.timing.steps,12);assert.equal(p.md.timing.frames,10);
  assert.equal(p.md.timing.durationFs,1.8);assert.equal(p.md.totalSteps,13);
  const plan=p.files.find(x=>x.name==='MD-PLAN.txt').text;
  assert.match(plan,/Nominal duration: 1\.95 fs/);
  assert.match(plan,/Complete blocks.*1\.8 fs/);
  assert.match(plan,/01.*0–0\.6 fs.*XDATCAR.*2.*2.*4/);
  assert.match(plan,/03.*1\.05–1\.8 fs.*XDATCAR.*5.*1.*5/);
  // The estimate comes from generated text, not a stale UI object.
  p.md.timing.stages[0].frames=888;
  assert.deepEqual(estimate('vasp',p,2).rows.map(x=>x.n),[2,3,5]);
});

test('Reference block grid agrees with explicit loops and constant-cost long schedules',()=>{
  for(let n=1;n<=30;n++)for(let a=1;a<=n+2;a++)for(let b=1;b<=n+2;b++){
    const stride=Math.min(n,a),cycles=b*a>n?1:b;
    let steps=0,frames=0;
    while(steps+cycles*stride<=n){
      for(let i=0;i<cycles;i++){steps+=stride;frames++;}
    }
    const r=vaspMdSampling(String(n),String(a),String(b));
    assert.deepEqual([r.steps,r.frames,r.stride,r.cycles,r.tail],[steps,frames,stride,cycles,n-steps]);
  }
  const max=vaspMdSampling(10000000,3,10000000);
  assert.equal(max.steps,9999999);assert.equal(max.frames,3333333);assert.equal(max.cycles,1);
  const p=buildVaspProject(f,{job:'nve',nsw:5,dt:1,version:'6.6.0',additional:'ML_LMLFF = .TRUE.\nML_MODE = run'});
  assert.equal(p.md.timing,undefined);
  assert.equal(estimate('vasp',p,2),null);
});
