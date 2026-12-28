import test from 'node:test';
import assert from 'node:assert/strict';
import {defectTasks,defectSettings,runDefects} from '../web/structure/potential-defects.mjs';
import {readTask} from '../web/structure/potential-tasks.mjs';
import {runPotentialTask} from '../web/structure/potential-engine.mjs';
import {resultFromRun,resultArchive,openResult,resultDat} from '../web/structure/potential-results.mjs';

const atom=(id,element,...position)=>({id,element,position});
const slab={units:'angstrom',origin:[1,2,3],pbc:[true,true,false],cell:[[3,0,0],[1,4,0],[2,1,10]],
  atoms:[atom('3','Si',1,2,5),atom(12,'C',3,4,4)]};
const bulk={...slab,pbc:[true,true,true],cell:[[3,0,0],[1,4,0],[0,0,4]]};
const layerA={...slab,atoms:slab.atoms.slice(0,1)},layerB={...slab,atoms:slab.atoms.slice(1)};
const periodic=(height,f=slab)=>({...f,pbc:[true,true,true],cell:[...f.cell.slice(0,2),[0,0,height]]});
const read=(task,v={},frames=[slab])=>defectSettings(frames[0],{task,model:'nep89',...v},frames);
const run=(task,v,frames=[slab],evaluate)=>runDefects(frames[0],read(task,v,frames),{frames,evaluate});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,a+' != '+b);
function energies(...values){
  return frame=>{
    assert.ok(values.length,'too many predictions');
    return {frame,energy:values.shift()};
  };
}

test('vacancies and substitutions compare like sites by original row, keeping IDs, ties and the pristine frame',async()=>{
  const f={...slab,atoms:[...slab.atoms,atom(17,'Si',2,3,5),atom(24,'Si',2,4,4)]};
  const original=structuredClone(f);
  const v={atom:3,allSites:true,muHost:-2,element:'H',muGuest:-4};
  const r=await run('vacancy',v,[f],energies(-10,-5,-8,-8));
  assert.deepEqual(r.tables.defects.rows,[[1,1,-5,5,3,3,3],[2,3,-8,2,0,0,1],[3,4,-8,2,0,0,1]]);
  assert.deepEqual(r.series[1][1].frame.atoms.map(a=>a.id),['3',12,24]);
  assert.equal(r.settings.muGuest,undefined);
  const sub=await run('substitution',v,[f],energies(-10,-9,-11,-10));
  assert.deepEqual(sub.tables.defects.rows,[[1,1,-9,1,3,2,3],[2,3,-11,-1,1,0,1],[3,4,-10,0,2,1,2]]);
  assert.deepEqual(sub.series[1][1].frame.atoms[2],atom(17,'H',2,3,5));
  assert.deepEqual(f,original);
});

test('missing reservoirs never imply zero, even when settings pass through JSON',async()=>{
  for(const [task,key] of [['vacancy','muHost'],['interstitial','muGuest'],['substitution','muHost'],
    ['substitution','muGuest'],['adsorb','muGuest'],['adsorb2d','muGuest']]){
    for(const x of [null,'',undefined,0]){
      const s=read(task,{muHost:0,muGuest:0,points:2,points2:2,[key]:x});
      const r=await runDefects(slab,JSON.parse(JSON.stringify(s)),{evaluate:energies(4,5,6,7,8)});
      const t=r.tables.defects??r.tables.adsorption;
      assert.equal(t.rows[0].at(-3),x===0?1:null);
      assert.deepEqual(t.rows[0].slice(-2),[0,1]);
      if(x!==0)assert.match(resultDat(t),/\tNA\t/);
    }
  }
});

test('fractional insertion includes origin and skew; added ID does not collide with numeric string tags',async()=>{
  const r=await run('interstitial',{fa:0,fb:1,fc:.5,muGuest:-1},[slab],energies(2,4));
  assert.deepEqual(r.series[1][0].frame.atoms.at(-1),atom(4,'H',3,6.5,8));
  assert.deepEqual(r.tables.defects.rows,[[1,3,4,2,3,0,1]]);
  await assert.rejects(run('interstitial',{fa:1,fb:0,fc:.2},[periodic(10)],energies(1)),/0\.1 Å.*#1/);
});

test('height scan respects the selected normal and projected origin, omits a periodic clash and preserves sample indices',async()=>{
  const f={...slab,pbc:[true,false,true],cell:[slab.cell[0],[1,0,-10],slab.cell[1]],
    atoms:[atom(11,'Si',1,2,1),atom(7,'C',3,4,2)]};
  const r=await run('adsorb',{normal:'b',fa:1,fb:0,start:0,end:2,points:3,muGuest:1},[f],energies(0,4,2));
  assert.deepEqual(r.tables.rejected.rows,[[1,3,1,0,0,1,0]]);
  assert.deepEqual(r.tables.adsorption.rows,[[1,1,0,1,4,4,3,2,2],[2,1,0,2,2,2,1,0,1]]);
  assert.deepEqual(r.series[1].map(r=>r.frame.atoms.at(-1).position),[[4,2,0],[4,2,-1]]);
  assert.deepEqual(r.summaries[1].points.map(p=>p.step),[2,3]);
  await assert.rejects(run('adsorb',{fa:0,fb:0,start:0,end:.05,points:2},[slab],energies(1)),/0\.1 Å/);
});

test('site map scans a half-open skew plane, omits clashes only, preserves tied ranks and does not swallow model failures',async()=>{
  const r=await run('adsorb2d',{height:0,points:3,points2:2},[slab],energies(0,1,1,4,2,1));
  assert.deepEqual(r.tables.rejected.rows,[[1,3,0,0,0,1,0]]);
  assert.deepEqual(r.tables.adsorption.rows.map(row=>row.at(-1)),[1,1,5,4,1]);
  assert.deepEqual(r.series[1].map(r=>r.frame.atoms.at(-1).position),
    [[2,2,5],[3,2,5],[1.5,4,5],[2.5,4,5],[3.5,4,5]]);
  await assert.rejects(run('adsorb2d',{},[slab],f=>{
    if(f.atoms.length>2)throw Error('failed prediction');
    return {frame:f,energy:0};
  }),/failed prediction/);
});

test('surface uses stoichiometric bulk scaling and both free faces; interface work has opposite sign to binding',async()=>{
  const twice={...bulk,atoms:[...bulk.atoms,atom(4,'C',2,2,3),atom(5,'Si',3,3,4)]};
  const surf=await run('surface',{},[slab,twice],energies(-8,-22));
  assert.deepEqual(surf.tables.surface.rows[0].slice(0,6),[0,12,2,.5,3,.125]);
  near(surf.tables.surface.rows[0][6],.125*16.02176634);
  for(const faces of [1,2]){
    const joined=faces===1?slab:bulk;
    const r=await run('interface',{faces},[joined,layerA,layerB],energies(-10,-2,-5));
    assert.deepEqual(r.tables.interface.rows[0].slice(0,6),[0,12,faces,-3,-.25/faces,.25/faces]);
    near(r.tables.interface.rows[0][6],.25*16.02176634/faces);
  }
});

test('periodic isolation uses the projected gap, highest sampled height and the chosen cutoff',()=>{
  for(const [task,v,extra,refs] of [['surface',{},0,[bulk]],['adsorb',{start:3,end:0},3,[]],
    ['adsorb2d',{height:2},2,[]],['interface',{faces:1},0,[layerA,layerB]]]){
    assert.doesNotThrow(()=>read(task,v,[periodic(7+extra),...refs]));
    assert.throws(()=>read(task,v,[periodic(6.99+extra),...refs]),/真空/);
    assert.doesNotThrow(()=>read(task,{...v,model:'mattersim'},[periodic(6+extra),...refs]));
  }
  assert.throws(()=>read('surface',{},[{...bulk,cell:[...slab.cell.slice(0,2),[100,0,6]]},bulk]),/真空/);
  assert.throws(()=>read('interface',{faces:2},[periodic(7),layerA,layerB]),/双界面/);
  assert.throws(()=>read('interface',{faces:2},[slab,layerA,layerB]),/双界面/);
  assert.throws(()=>read('interface',{},[slab,periodic(5,layerA),layerB]),/真空/);
});

test('reference count, order, periodicity, composition, vector matching, supported inputs and bounds are checked',()=>{
  const open={...slab,cell:null,pbc:[false,false,false]};
  const wrong={...layerA,cell:[[3,0,0],[0,4,0],slab.cell[2]]};
  const many={...slab,atoms:Array.from({length:65},(_,i)=>atom(i,'C',i,0,0))};
  for(const args of [
    ['surface'],['surface',{faces:1},[slab,bulk]],['surface',{},[bulk,slab]],['surface',{},[layerA,bulk]],
    ['interface',{},[slab,layerA]],['interface',{},[slab,layerA,layerA]],['interface',{},[slab,wrong,layerB]],
    ['interface',{faces:3},[slab,layerA,layerB]],['vacancy',{},[layerA]],['vacancy',{atom:3}],
    ['vacancy',{allSites:true},[many]],['vacancy',{charge:1}],['vacancy',{model:'orbmol'},[open]],
    ['substitution',{element:'Si'}],['substitution',{element:'Xx'}],['substitution',{muHost:NaN}],
    ['interstitial',{},[open]],['interstitial',{fc:1.01}],['interstitial',{muGuest:Infinity}],
    ['adsorb',{start:-1}],['adsorb',{points:1}],['adsorb',{normal:'a'}],['adsorb',{end:21}],
    ['adsorb2d',{points2:52}],['adsorb2d',{height:-.1}],['adsorb2d',{points:51,points2:51},[many]]
  ])assert.throws(()=>read(...args),e=>!!e.english,JSON.stringify(args));
});

test('failed, stale or cancelled calculations cannot yield site rankings',async()=>{
  await assert.rejects(run('vacancy',{},[slab],energies(0,NaN)),/有限能量/);
  await assert.rejects(run('vacancy',{},[slab],()=>({frame:slab,energy:1})),/不匹配/);
  await assert.rejects(run('vacancy',{},[slab],frame=>({frame,modelId:'ms5',energy:1})),/不匹配/);
  const abort=new AbortController();
  await assert.rejects(runDefects(slab,read('vacancy'),{signal:abort.signal,evaluate:frame=>{
    if(frame.atoms.length===1)abort.abort();
    return {frame,energy:0};
  }}),{name:'AbortError'});
});

test('all seven NEP89 studies preserve reference frames, numeric tables and settings in offline archives',async()=>{
  for(const task of Object.keys(defectTasks)){
    const frames=task==='surface'?[slab,bulk]:task==='interface'?[slab,layerA,layerB]:[slab];
    const settings=readTask({task,model:'nep89',points:2,points2:2,fa:0,fb:0,start:0,end:1,height:0},slab,{frames});
    const progress=[];
    const r=await runPotentialTask(slab,settings,{frames:frames.length>1?structuredClone(frames):undefined,
      progress:info=>progress.push(info.fraction)});
    assert.equal(progress.at(-1),1);
    assert.ok(progress.every((x,i)=>x>=0&&x<=1&&(!i||x>=progress[i-1])));
    const restored=await openResult(await resultArchive(resultFromRun(r,slab)));
    assert.deepEqual(restored.settings,r.settings);
    assert.deepEqual(restored.tables,r.tables);
    assert.deepEqual(restored.rows.map(row=>row.frame),r.series.flat().map(x=>x.frame));
    assert.ok(restored.rows.every(row=>row.modelId==='nep89'&&Number.isFinite(row.energy)));
    const table=r.tables.defects??r.tables.adsorption;
    if(table)for(const row of table.rows){
      const energy=restored.rows[row[0]].energy;
      assert.equal(row.at(-5),energy);
      near(row.at(-4),energy-restored.rows[0].energy);
    }
  }
});
