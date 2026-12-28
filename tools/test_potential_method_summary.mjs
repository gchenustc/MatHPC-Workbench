import test from 'node:test';
import assert from 'node:assert/strict';
import {checkFrame} from '../web/structure/potential-check.mjs';
import {readTask} from '../web/structure/potential-tasks.mjs';
import {runSummary} from '../web/structure/potential-run-summary.mjs';
import {runPotentialTask} from '../web/structure/potential-engine.mjs';
import {resultFromRun,resultArchive,openResult} from '../web/structure/potential-results.mjs';
import {prepareComparison} from '../web/structure/potential-comparison.mjs';

const frame=checkFrame('nep89');
const plan=(task,params={},f=frame,extra={})=>readTask({model:'nep89',task,...params},f,extra);
const summary=(s,english=true,f=frame,p)=>Object.fromEntries(runSummary(s,f,english,p).flatMap(g=>g.items));
const shared=(task,params)=>prepareComparison(['nep89','mattersim'].map(model=>plan(task,{...params,model})),[frame]).shared.settings;
const skip=!process.env.RDT_MODEL_FIXTURES;

test('thermal states use the recorded axes and show only active pressure or harmonic controls',()=>{
  const params={temperatures:'250 310 480',pressures:'-1.5 0 2',steps:120,burn:20,block:10,barostatInterval:2,volumeStep:.4,seed:0};
  const s=plan('thermalGrid',params),fields=summary(s);
  assert.equal(fields.Temperatures,'250 · 310 · 480 K');
  assert.equal(fields.Pressures,'-1.5 · 0 · 2 GPa');
  assert.equal(fields['State points'],'9');
  assert.equal(fields['Steps per window'],'120 steps');
  assert.equal(fields['Discard per window'],'20 steps');
  assert.equal(fields['Block length'],'10 steps');
  assert.equal(fields['Barostat interval'],'2 steps');
  assert.equal(fields['Volume trial half-width'],'0.4 %');
  assert.equal(fields['Base seed'],'0');
  assert.deepEqual(summary(shared('thermalGrid',params)),fields);
  const nvt=plan('thermalGrid',{...params,ensemble:'nvt',harmonic:'5 6 7'});
  const fixed=summary({...nvt,P:[99],barostatInterval:9,jump:10,volumeStep:10});
  assert.equal(fixed['State points'],'3');
  assert.equal(fixed['Harmonic frequencies'],'3');
  assert.equal(fixed.Ensemble,'NVT');
  assert.doesNotMatch(JSON.stringify(fixed),/GPa|[Bb]arostat|[Vv]olume trial/);
  assert.equal(summary(nvt,false)['温度序列'],'250 · 310 · 480 K');
});

test('thermal elasticity distinguishes the volume reference from the strained windows',()=>{
  const s=plan('thermalElastic',{temperatures:'313',pressures:'2.5',strains:'0.07 0.5',bornEvery:6});
  const data=summary(s);
  assert.equal(data.Ensemble,'NPT → NVT');
  assert.equal(data['Engineering strains'],'±0.07 · ±0.5 %');
  assert.equal(data['Affine check interval'],'6 steps');
  assert.equal(data['State points'],'1');
  assert.equal(data['Volume jump cutoff'],undefined);
});

test('phonons and QHA keep displacement, DOS, thermal and volume sampling distinct',()=>{
  const controls={displacement:.012,cutoffTHz:0,tempPoints:8,minTemp:0,maxTemp:700,
    supercell:2,mesh:4,bandPoints:7,dosWidth:.2,minPercent:91,maxPercent:108,points:7,pressureGPa:2};
  const phonons=summary(plan('phonons',controls));
  assert.equal(phonons.Supercell,'2 × 2 × 2');
  assert.equal(phonons['q mesh'],'4 × 4 × 4');
  assert.equal(phonons['Central displacement'],'0.012 Å');
  assert.equal(phonons['Low-frequency cutoff'],'0 THz');
  assert.equal(phonons['Temperature range'],'0 → 700 K');
  assert.equal(phonons['Temperature points'],'8');
  assert.equal(phonons['Intervals per path segment'],'7');
  assert.equal(phonons['DOS broadening'],'0.2 THz');
  assert.equal(phonons['External pressure'],undefined);
  const qha=summary({...plan('qha',controls),dosWidth:.2,bandPoints:7});
  assert.equal(qha['Relative volume'],'91 → 108 %');
  assert.equal(qha['Volume points'],'7');
  assert.equal(qha['External pressure'],'2 GPa');
  assert.equal(qha['DOS broadening'],undefined);
  assert.deepEqual(summary(shared('qha',controls)),qha);
  for(const mode of ['molecular','gamma']){
    const fields=summary({...controls,mode});
    assert.equal(fields.Supercell,undefined);
    assert.equal(fields['q mesh'],undefined);
    assert.equal(fields['Central displacement'],'0.012 Å');
  }
});

test('unsupported and incomplete research records never reconstruct live defaults or raw text',()=>{
  const s={mode:'thermalGrid',temperatures:'private/file.txt',T:[0,NaN],P:[null],steps:'8',burn:-1};
  assert.deepEqual(Object.keys(summary(s)),['Task','Structure','Periodic axes']);
  assert.deepEqual(Object.keys(summary({mode:'qha',supercell:1.1,mesh:Infinity,bandPoints:5})),['Task','Structure','Periodic axes']);
});

test('NEP89 thermal and phonon archives recover the sampled axes and mesh', {skip},async()=>{
  for(const [mode,params] of [['thermalGrid',{steps:4,burn:1,block:2,temperatures:'200 320',pressures:'0 2',barostatInterval:1}],
    ['phonons',{supercell:2,mesh:3,bandPoints:4,displacement:.008}]]){
    const s=plan(mode,params);
    const run=await runPotentialTask(frame,s);
    const p=await openResult(await resultArchive(resultFromRun(run,frame)));
    const info=summary(p.settings,true,p.initial,p);
    assert.deepEqual(info,summary(s));
    if(mode==='thermalGrid'){
      assert.equal(+info['State points'],p.tables.thermal_states.rows.length);
      assert.deepEqual(p.tables.thermal_states.rows.map(row=>row.slice(1,3)).sort(),[[200,0],[200,2],[320,0],[320,2]]);
    }else{
      assert.equal(info['q mesh'],'3 × 3 × 3');
      assert.equal(p.tables.phonon_mesh.rows.length,3**3*3*frame.atoms.length);
    }
  }
});
