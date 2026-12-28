// Offline execution tests on synthetic cells, not reference phase predictions.
import test from 'node:test';
import assert from 'node:assert/strict';
import {catalogue,settings,run} from '../web/structure/potential-materials.mjs';
import {openResult,resultArchive,resultFromRun,resultDat} from '../web/structure/potential-results.mjs';
import {potentials} from '../web/structure/energy-calculator.mjs';
import {replicate} from '../web/structure/potential-materials-defects.mjs';
import {readTask} from '../web/structure/potential-tasks.mjs';
import {runPotentialTask} from '../web/structure/potential-engine.mjs';

function cell(dimensions,sites,species){
  return {units:'angstrom',pbc:[true,true,true],origin:[0,0,0],
    cell:dimensions.map((x,i)=>dimensions.map((_,j)=>i===j?x:0)),
    atoms:sites.map((r,i)=>({id:i+1,element:species[i]??species[0],position:r.map((x,k)=>x*dimensions[k])}))};
}
const fcc=[[0,0,0],[0,.5,.5],[.5,0,.5],[.5,.5,0]];
const metal=(a,elements)=>cell([a,a,a],fcc,elements);
const Al=metal(4.05,['Al']),Ni=metal(3.52,['Ni']),alloy=metal(3.60,['Al','Ni','Ni','Ni']);
const diamond={...cell([5.43,5.43,5.43],[[0,0,0],[.25,.25,.25]],['Si']),
  cell:fcc.slice(1).map(v=>v.map(x=>x*5.43))};
const beta=cell([4.70,4.70,2.60],[[0,0,0],[.5,.5,.5],[0,.5,.25],[.5,0,.75]],['Si']);
const jobs={
  minimaHopping:[{steps:15,hops:2,escapeSteps:3,kick:450},[Al],'low_candidates'],
  pressureHull:[{steps:24,pressureGPa:3,expected:'AlNi AlNi3',cellMode:'volume'},[Al,Ni,alloy],'hull_phases'],
  phaseBracket:[{steps:24,pressures:'0 15 40',width:1,rounds:5},[diamond,beta],'pressure_gaps'],
  // Exercise the small-volume guard with identical phases, no physical anchor.
  coexistenceLine:[{verified:true,steps:12,burn:4,block:2,barostatInterval:1,volumeFloor:2},[Al,Al],'clapeyron_samples'],
  defectConvergence:[{steps:16,sizes:'1 1 1\n2 1 1'},[Al],'size_series'],
  vacancyBinding:[{steps:16,element:'Mg',shells:1},[Al],'binding_pairs'],
  wulffShape:[{planes:'1 0 0 1\n1 1 1 1.2',symmetry:'cubic',environment:'vacuum'},[Al],'wulff_families'],
  slipBarrier:[{points:5},[Al],'fault_line']
};
for(const task of Object.keys(catalogue))test(task+' runs with verified local weights and round-trips an offline result',async t=>{
  const [v,frames,key]=jobs[task],input=structuredClone(frames),f=input[0];
  const config=settings(f,{model:'nep89',task,...v},{frames:input}),progress=[];
  const result=await run(f,structuredClone(config),{progress:info=>progress.push(info.fraction)});
  assert.deepEqual(input,frames);
  assert.equal(progress.at(-1),1);
  assert.ok(progress.every((x,i)=>x>=0&&x<=1&&(!i||x>=progress[i-1])));
  assert.ok(!Object.hasOwn(result.settings,'payload'));
  const packet=resultFromRun(result,f);
  const loaded=await openResult(await resultArchive(packet));
  assert.deepEqual(loaded,JSON.parse(JSON.stringify(packet)));
  assert.deepEqual(loaded.models.map(m=>m.id),task==='phaseBracket'?['nep89','mattersim']:['nep89']);
  assert.ok(loaded.models.every(m=>m.sha256===potentials[m.id].digest));
  assert.ok(loaded.rows.every(x=>Number.isFinite(x.energy)&&x.forces.length===x.frame.atoms.length));
  for(const table of Object.values(loaded.tables))assert.doesNotMatch(resultDat(table),/undefined|NaN|Infinity/);
  const rows=loaded.tables[key].rows;
  assert.ok(rows.length);
  const read=k=>loaded.tables[k].rows;
  if(task==='minimaHopping')assert.equal(read('escape_steps').length,8);
  if(task==='pressureHull')assert.ok(rows.some(x=>x[8]===1));
  if(task==='phaseBracket')assert.ok(rows.length>=6&&rows.some(x=>x[4]!=null));
  if(task==='coexistenceLine'){
    assert.equal(read('coexistence_line').length,1);
    assert.equal(rows[0].at(-1),1);
    assert.equal(rows[0][10],null);
  }
  if(task==='defectConvergence')assert.ok(rows.every(x=>Number.isFinite(x[11])));
  if(task==='vacancyBinding')assert.ok(rows.every(x=>Number.isFinite(x[7])&&Number.isFinite(x[8])));
  if(task==='wulffShape')assert.ok(Math.abs(rows.reduce((a,x)=>a+x.at(-1),0)-1)<1e-9);
  if(task==='slipBarrier')assert.ok(Math.abs(rows.at(-1)[5])<1e-5);
  t.diagnostic(JSON.stringify({models:loaded.models.map(m=>m.id),frames:loaded.rows.length,
    table:key,values:rows,limits:loaded.rows[0].warnings}));
});

test('T07 Al4 starting motifs use equal search limits and compare the candidate counts',async t=>{
  const motifs=[
    [[0,0,0],[2.65,0,0],[1.325,2.295,0],[1.325,.765,2.16]],
    [[0,0,0],[2.65,0,0],[2.65,2.65,0],[0,2.65,0]],
    [[0,0,0],[2.65,0,0],[0,2.65,0],[2.65,-2.65,0]]
  ];
  const limits={model:'nep89',task:'minimaHopping',steps:70,hops:4,escapeSteps:32,kick:850,seed:913,dt:1,tolerance:.02};
  const counts=[];
  for(const sites of motifs){
    const f={units:'angstrom',pbc:[false,false,false],atoms:sites.map((position,i)=>({id:i+1,position,element:'Al'}))};
    const trial=await runPotentialTask(f,readTask(limits,f));
    const p=await openResult(await resultArchive(resultFromRun(trial,f)));
    const candidates=p.tables.low_candidates.rows;
    assert.equal(p.tables.escape_attempts.rows.length,5);
    assert.equal(p.tables.escape_steps.rows.length,132);
    assert.ok(candidates.every(x=>x[6]<=limits.tolerance&&x[5]>=0));
    assert.ok(p.rows[0].warnings.includes('nonbulk'));
    counts.push(candidates.length);
    t.diagnostic(JSON.stringify({Al4Motif:counts.length,limits,candidates}));
  }
  assert.ok(counts.every(n=>n>=1)&&counts.some(n=>n>1));
});

// The checkbox is set on a synthetic test fixture only. No independent
// physical coexistence point, phase identity or statistical convergence is
// inferred from the two short runs. Reverse sampling has a separate seed.
test('T10 two equal-size Si cells perform forward and reverse predictor/corrector trials',async t=>{
  const phaseA=cell([5.43,5.43,5.43],[...fcc,...fcc.map(v=>v.map(k=>k+.25))],['Si']);
  const phaseB=replicate(beta,[2,1,1]);
  const limits={model:'nep89',task:'coexistenceLine',verified:true,steps:72,burn:24,block:8,
    barostatInterval:2,volumeStep:.15,intervals:2,anchorT:300,anchorP:2,advanceT:2,seed:1};
  const frames=[phaseA,phaseB],seeds=new Set();
  for(const direction of [1,-1]){
    const trial=await runPotentialTask(phaseA,readTask(limits,phaseA,{frames}));
    const p=await openResult(await resultArchive(resultFromRun(trial,phaseA)));
    const line=p.tables.coexistence_line.rows,states=p.tables.clapeyron_samples.rows;
    assert.equal(line.length,3);
    assert.ok(p.rows[0].warnings.includes('matShortLine'));
    assert.ok(line.every(x=>!x[11]));
    for(const r of p.tables.clapeyron_phases.rows){
      assert.equal(r[8],48);assert.equal(r[9],24);assert.ok(r[10]>0);
      assert.ok(!seeds.has(r[3]));seeds.add(r[3]);
    }
    for(const [step,x] of line.entries()){
      assert.equal(x[3],limits.anchorT+2*step*direction);
      if(!step)continue;
      const previous=line[step-1],forecast=states.find(r=>r[3]===step&&r[4]===1);
      const corrected=previous[4]+direction*(previous[9]+forecast[10]);
      assert.ok(Math.abs(x[4]-corrected)<1e-10);
    }
    t.diagnostic(JSON.stringify({direction,syntheticAnchor:true,T_K_and_P_GPa:line.map(x=>x.slice(3,5)),limits:p.rows[0].warnings}));
    limits.anchorT=line.at(-1)[3];limits.anchorP=line.at(-1)[4];
    limits.advanceT=-2;limits.seed=2001;
  }
  assert.equal(limits.anchorT,300);
  t.diagnostic(JSON.stringify({roundTripPressureMismatchGPa:limits.anchorP-2,provisional:true}));
});
