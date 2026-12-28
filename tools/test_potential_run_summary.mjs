import test from 'node:test';
import assert from 'node:assert/strict';
import {checkFrame} from '../web/structure/potential-check.mjs';
import {readTask} from '../web/structure/potential-tasks.mjs';
import {prepareComparison} from '../web/structure/potential-comparison.mjs';
import {runSummary} from '../web/structure/potential-run-summary.mjs';

const frame=checkFrame('nep89');
frame.velocityUnit='angstrom/fs';
frame.atoms.forEach((a,i)=>{a.velocity=[i ? .001 : -.001,0,0];});
frame.title='private-reference.cif';
function plan(v){return readTask({model:'nep89',...v},frame);}
const overview=s=>Object.fromEntries(runSummary(s,frame,true).flatMap(g=>g.items));
const raw=s=>JSON.stringify(runSummary(s,frame,true));

test('static results do not advertise hidden volume scan defaults or payloads',()=>{
  const s=plan({task:'single'});
  assert.equal(s.steps,9);
  assert.deepEqual(overview(s),{Task:'Single point',Structure:'CSi · 2 atoms','Periodic axes':'a · b · c'});
  assert.doesNotMatch(raw({...s,payload:frame,dt:.5,temperature:300}),/private|300|scan|0\.5|velocity/i);
  const molecule=runSummary({...s,charge:-1,multiplicity:2},{atoms:[{element:'H'}],pbc:[false,false,false]});
  assert.deepEqual(Object.fromEntries(molecule[0].items),{任务:'单点能量与力',结构:'H · 1 个原子',周期方向:'非周期',净电荷:'-1 e',自旋多重度:'2'});
  const scan=overview(plan({task:'scan',points:9,minPercent:87,maxPercent:105,externalGPa:-2,eos:'birch'}));
  assert.equal(scan['Equation of state'],'Birch–Murnaghan');
  assert.equal(scan['Relative volume'],'87 → 105 %');
  assert.equal(scan['External pressure'],'-2 GPa');
  assert.equal(scan.Samples,'9');
});

test('relaxation shows limits rather than actual steps, and deduplicates fixed site numbers',()=>{
  const fixed=plan({task:'relax',steps:4,optimizer:'cg'});
  const a=overview({...fixed,pressureGPa:500,stressTolerance:1,frozen:[{i:0},{i:0}],locks:[{}],rules:[{},{}]});
  assert.equal(a.Optimizer,'CG');
  assert.equal(a['Step limit'],'4 steps');
  assert.equal(a['Force tolerance'],'0.03 eV/Å');
  assert.equal(a['Sites with fixed axes'],'1');
  assert.equal(a['Custom rules'],'2');
  assert.equal(a['Internal constraints'],'1');
  assert.ok(!('External pressure' in a)&&!('Stress tolerance' in a));
  const full=overview(plan({task:'relax',cellMode:'full',optimizer:'plbfgs',pressureGPa:50,stressTolerance:.002}));
  assert.equal(full.Optimizer,'Preconditioned L-BFGS');
  assert.equal(full['External pressure'],'50 GPa');
  assert.equal(full['Stress tolerance'],'0.002 GPa');
});

test('one shared NVE input never shows stale 300 K or inactive optimization and bath controls',()=>{
  const settings=['nep89','mattersim'].map(model=>plan({task:'md',model,ensemble:'nve',steps:3,start:'velocities',removeDrift:true}));
  const {shared}=prepareComparison(settings,[frame]);
  assert.equal(shared.settings.temperature,0);
  const legacy={...shared.settings,temperature:300};
  assert.deepEqual(runSummary(legacy,frame,true),runSummary(shared.settings,frame,true));
  const copy=structuredClone(shared);
  const summary=runSummary(shared.settings,shared.frames[0],true);
  assert.deepEqual(summary,runSummary(settings[0],frame,true));
  assert.deepEqual(shared,copy);
  const a=Object.fromEntries(summary.flatMap(g=>g.items));
  assert.equal(a.Ensemble,'NVE');
  assert.equal(a['Remove COM drift'],'Yes');
  assert.equal(a['Time step'],'0.5 fs');
  assert.equal(a['Initial velocities'],'From structure');
  assert.doesNotMatch(JSON.stringify(summary),/300|GPa|thermostat|tolerance|private|\/Å|nep89|mattersim/i);
  assert.equal(overview(plan({task:'md',ensemble:'nve',temperature:0}))['Sampling temperature'],'0 K');
});

test('NPT separates bath and pressure, with only proposal controls for Monte Carlo',()=>{
  const s=plan({task:'md',ensemble:'npt',start:'velocities',removeDrift:true,temperature:430,pressureGPa:-5,barostatInterval:1,volumeStep:.25,tauFs:90});
  const a=overview({...s,tauPFs:1200,compressibility:.01});
  assert.equal(a['Bath target'],'430 K');
  assert.equal(a['Thermostat time'],'90 fs');
  assert.equal(a['External pressure'],'-5 GPa');
  assert.equal(a['Barostat interval'],'1 step');
  assert.equal(a['Volume trial half-width'],'0.25 %');
  assert.match(a.Barostat,/^MC/);
  assert.match(a.Thermostat,/Langevin/);
  for(const k of ['Sampling temperature','Barostat time','Compressibility'])assert.ok(!(k in a));
});

test('tensor loading preserves all signs and axis order, distinct from scalar pressure',()=>{
  const s=plan({task:'ensembleRun',ensemble:'npt',thermostat:'nhc',barostat:'stress',
    sigmaXX:-1,sigmaYY:2,sigmaZZ:-4,sigmaYZ:3,sigmaXZ:-5,sigmaXY:6,chainLength:6,subcycles:2,compressibility:.002,tauPFs:1500});
  const a=overview({...s,pressureGPa:555,volumeStep:1});
  assert.equal(a.Ensemble,'NσT');
  assert.equal(a['Normal stress xx / yy / zz'],'-1 / 2 / -4 GPa');
  assert.equal(a['Shear stress yz / xz / xy'],'3 / -5 / 6 GPa');
  assert.equal(a['Chain length'],'6');
  assert.equal(a['Chain substeps'],'2');
  assert.equal(a['Barostat time'],'1500 fs');
  assert.equal(a.Compressibility,'0.002 GPa⁻¹');
  assert.ok(!('External pressure' in a)&&!('Volume trial half-width' in a));
  assert.match(JSON.stringify(runSummary(s,frame)),/参考应力/);
});

test('NPH has a piston mass reference and no target temperature, especially on restart',()=>{
  const s=plan({task:'ensembleRun',ensemble:'nph',initialK:225,pistonK:400,tauPFs:1000,equilibration:6,saveEvery:3});
  assert.equal(overview(s)['Sampling temperature'],'225 K');
  for(const start of ['resume','previous','velocities']){
    const a=overview({...s,start,removeDrift:true,thermostat:'nhc',tauFs:101});
    assert.equal(a['Piston mass reference'],'400 K');
    assert.equal(a['Piston time'],'1000 fs');
    assert.equal(a['Equilibration cutoff'],'6');
    assert.equal(a['Save interval'],'3 steps');
    assert.equal('Remove COM drift' in a,start!=='resume');
    for(const k of ['Sampling temperature','Thermostat','Thermostat time','Bath target'])assert.ok(!(k in a));
  }
});

test('restart step ranges require the actual trajectory and its matching clock',()=>{
  const s={mode:'ensembleRun',ensemble:'nve',start:'resume',steps:16,dt:.5,model:'demo',
    checkpoint:{version:1,step:40,checksum:'a'.repeat(64)},removeDrift:true,equilibration:0};
  const packet={settings:s,segments:[{start:0,count:3}],rows:[24,32,40].map(step=>({modelId:s.model,step,timeFs:step*.5}))};
  const show=()=>Object.fromEntries(runSummary(s,frame,true,packet).flatMap(g=>g.items));
  assert.equal(show()['Step range'],'24 → 40');
  assert.ok(!('Equilibration cutoff' in show()));
  packet.rows[1].timeFs=12;
  assert.equal(show()['Initial velocities'],'Checkpoint clock unverified');
  assert.ok(!('Step range' in show()));
});

test('stages retain the time order with no invented zero-temperature reset',()=>{
  const s=plan({task:'protocol',dt:.25,barostatInterval:1,stages:[
    {ensemble:'nvt',steps:3,temperature:100,endTemperature:200},
    {ensemble:'nve',steps:2},
    {ensemble:'npt',steps:4,temperature:200,endTemperature:200,startPressure:5,endPressure:0}
  ]});
  const groups=runSummary(s,frame,true);
  assert.deepEqual(groups.slice(2).map(g=>g.name),['Stage 1 · NVT','Stage 2 · NVE','Stage 3 · NPT']);
  assert.equal(overview(s)['Run length'],'9 steps');
  assert.equal(overview(s)['Sampling temperature'],'100 K');
  assert.equal(Object.fromEntries(groups[2].items)['Bath target'],'100 → 200 K');
  assert.deepEqual(groups[3].items,[['Stage length','2 steps']]);
  assert.equal(Object.fromEntries(groups[4].items)['External pressure'],'5 → 0 GPa');
  assert.equal(Object.fromEntries(groups[4].items)['Bath target'],'200 K');
});

test('old and unrecognized tasks expose no unverified controls',()=>{
  for(const mode of ['__proto__','constructor','unknown',null,{},undefined])
    assert.deepEqual(runSummary({mode,steps:100,temperature:150},null,true),[]);
  const old=raw({mode:'protocol',stages:[null,{},undefined],dt:'0.01'});
  assert.doesNotMatch(old,/undefined|NaN|null|0.01/);
  const a=overview({mode:'trajectoryWatch',ensemble:'nvt',start:'fresh',watchEvery:20,thermostat:'csvr',warnForce:.08});
  assert.equal(a['Check interval'],'20 steps');
  assert.equal(a['Force alert'],'0.08 eV/Å');
  assert.match(a.Thermostat,/CSVR/);
});
