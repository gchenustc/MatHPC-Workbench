import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pathTasks,pathSettings,runPath} from '../web/structure/potential-paths.mjs';
import {resultFromRun,resultArchive,openResult} from '../web/structure/potential-results.mjs';
import {checkFrame} from '../web/structure/potential-check.mjs';
import {calculate} from '../web/structure/energy-calculator.mjs';
import {inputFrame,inputSource} from '../web/structure/input-start.mjs';
import {readTask} from '../web/structure/potential-tasks.mjs';
import {runPotentialTask} from '../web/structure/potential-engine.mjs';

const point=(x,y=0,z=0)=>({units:'angstrom',atoms:[{element:'Si',position:[x,y,z]}]});
const close=(a,b,eps=1e-8)=>assert.ok(Math.abs(a-b)<eps,a+' vs '+b);
const pair=[point(-1),point(1)];
const read=(task,frames,v={})=>pathSettings(frames[0],{model:'nep89',task,...v},frames);
const run=(task,frames,v,evaluate)=>runPath(frames[0],read(task,frames,v),{frames,evaluate});
function well(frame,bend=0){
  const [x,y,z]=frame.atoms[0].position,d=1-x*x,h=y-bend*d;
  return {frame,energy:d*d+2*h*h+z*z,forces:[[4*x*d-8*bend*x*h,-4*h,-2*z]]};
}

test('NEB relaxes a curved valley with fixed endpoints, storing physical and projected forces separately',async()=>{
  const orig=structuredClone(pair);
  const result=await run('neb',pair,{steps:200,tolerance:1e-4},f=>well(f,.2));
  const {points,status}=result.summaries[0],band=result.series[0];
  assert.equal(status,'converged');
  assert.deepEqual(pair,orig);
  assert.deepEqual(band[0].frame.atoms[0].position,[-1,0,0]);
  assert.deepEqual(band.at(-1).frame.atoms[0].position,[1,0,0]);
  close(band[3].frame.atoms[0].position[1],.2,1e-4);
  assert.ok(points.at(-1).reactionDistance>2);
  assert.ok(points[2].residual<=1e-4&&Math.abs(band[2].forces[0][0])>.2);
  const [index,forward,reverse,change,interior,ok]=result.tables.barrier.rows[0];
  assert.deepEqual([index,interior,ok],[3,1,1]);
  close(forward,1);close(reverse,1);close(change,0);
  const limited=await run('neb',pair,{steps:1,tolerance:1e-5},f=>well(f,.2));
  assert.equal(limited.summaries[0].status,'step-limit');
  assert.equal(limited.tables.barrier.rows[0].at(-1),0);
});

test('only CI-NEB climbs to the missing saddle on an even double-well grid',async()=>{
  const config={images:6,steps:200,tolerance:1e-4};
  for(const task of ['diffusion','neb','cineb']){
    const r=await run(task,pair,config,f=>well(f));
    const [peak,height,,,interior,ok]=r.tables.barrier.rows[0];
    close(height,task==='cineb'?1:.96**2);
    assert.equal(interior,1);assert.equal(ok,task==='diffusion'?null:1);
    assert.deepEqual(r.tables.path.rows.filter(row=>row.at(-1)).map(row=>row[0]),task==='cineb'?[peak]:[]);
    if(task==='cineb')close(r.series[0][peak].frame.atoms[0].position[0],0,1e-4);
  }
});

test('skew, partial PBC uses the nearest unwrapped image and a monotone scan has no internal peak',async()=>{
  const periodic=f=>({...f,pbc:[true,true,false],cell:[[4,0,0],[1,3,0],[0,0,6]]});
  const frames=[periodic(point(.1)),periodic(point(1.3,2.9,6))],saved=structuredClone(frames);
  const r=await run('diffusion',frames,{images:3},frame=>({frame,energy:frame.atoms[0].position[2],forces:[[0,0,-1]]}));
  const [x,y,z]=r.series[0][1].frame.atoms[0].position;
  close(x,.2);close(y,-.05);close(z,3);
  close(r.tables.path.rows.at(-1)[1],Math.hypot(.2,.1,6));
  assert.deepEqual(r.tables.barrier.rows[0],[2,6,0,6,0,null]);
  assert.deepEqual(frames,saved);
  assert.throws(()=>read('neb',[frames[0],periodic(point(4.1))]));
});

test('Dimer rotates toward the negative mode and does not label a minimum as converged',async()=>{
  // E = -2u² + v² + z², u=(x+y)/sqrt(2), v=(x-y)/sqrt(2).
  const r=await run('dimer',[point(.25,.15,.2)],{steps:150,tolerance:1e-4},frame=>{
    const [x,y,z]=frame.atoms[0].position;
    return {frame,energy:(x-y)**2/2-(x+y)**2+z*z,forces:[[x+3*y,3*x+y,-2*z]]};
  });
  assert.equal(r.summaries[0].status,'converged');
  const row=r.tables.dimer.rows.at(-1),mode=r.tables.dimer_mode.rows[0];
  close(row[3],-4);close(row[4],0);assert.ok(row[5]<=1e-4);
  close(mode[2],Math.SQRT1_2);close(mode[3],Math.SQRT1_2);close(mode[4],0);
  assert.equal(mode[0],r.series[0].length-1);
  assert.ok(Math.hypot(...r.series[0].at(-1).frame.atoms[0].position)<1e-4);
  const positive=await run('dimer',[point(0)],{steps:1},frame=>{
    const [x]=frame.atoms[0].position;
    return {frame,energy:x*x,forces:[[-2*x,0,0]]};
  });
  assert.equal(positive.summaries[0].status,'step-limit');
  assert.equal(positive.series[0].length,2);
  const escape=await run('dimer',[point(-1)],{steps:150,tolerance:1e-4},f=>well(f));
  assert.equal(escape.summaries[0].status,'converged');
  close(escape.series[0].at(-1).energy,1);
});

test('1D and 2D grids select one atom, preserve descending axes and reference their own minimum',async()=>{
  const f={...point(8),atoms:[...point(8).atoms,...point(0).atoms]};
  const evaluate=frame=>{
    const [x,,z]=frame.atoms[1].position;
    return {frame,energy:2*z*z+x*x-5,forces:[[0,0,0],[-2*x,0,-4*z]]};
  };
  const cfg={atom:2,axis:'z',axis2:'x',points:3,start:1,end:-1,start2:-2,end2:0,points2:2};
  const line=await run('pes1d',[f],{...cfg,points2:NaN},evaluate);
  assert.deepEqual(line.tables.pes.rows,[[0,1,null,-3,2],[1,0,null,-5,0],[2,-1,null,-3,2]]);
  const grid=await run('pes2d',[f],cfg,evaluate);
  assert.deepEqual(grid.tables.pes.rows.map(row=>row[4]),[6,4,6,2,0,2]);
  for(const [i,x,y] of grid.tables.pes.rows){
    const atoms=grid.series[0][i].frame.atoms;
    assert.deepEqual(atoms[0].position,[8,0,0]);
    assert.deepEqual(atoms[1].position,[y,0,x]);
    assert.equal(grid.summaries[0].points[i].reactionDistance,x);
  }
});

test('reject unmatched identity, geometry, masks, invalid steps, aliases and excessive costs before evaluation',async()=>{
  const f=checkFrame('nep89'),end=structuredClone(f);
  f.atoms.forEach((a,i)=>a.id=i+1);
  end.atoms[1].position[0]+=.2;
  assert.throws(()=>read('neb',[f,end]));
  end.atoms.forEach((a,i)=>a.id=String(i+1));
  assert.ok(read('neb',[f,end]));
  for(const edit of [
    a=>a.atoms.pop(),a=>a.atoms[0].element='O',a=>a.atoms[0].id=3,
    a=>a.cell[0][0]=.02,a=>a.origin=[0,1,0],a=>a.pbc[0]=false,
    a=>a.atoms[0].movable=[false,true,true]
  ]){
    const bad=structuredClone(end);edit(bad);
    assert.throws(()=>read('cineb',[f,bad]),e=>!!e.english);
  }
  assert.throws(()=>read('neb',[f]));
  assert.throws(()=>read('neb',pair,{images:2}));
  assert.throws(()=>read('cineb',pair,{spring:NaN}));
  assert.throws(()=>read('dimer',[f],{separation:0}));
  assert.throws(()=>read('dimer',[f],{steps:2.2}));
  assert.throws(()=>read('pes2d',[f],{axis:'z',axis2:'z'}));
  assert.throws(()=>read('pes1d',[f],{atom:3}));
  assert.throws(()=>read('pes1d',[f],{start:0,end:0}));
  const big={...point(0),atoms:Array.from({length:100},(_,i)=>point(i).atoms[0])};
  assert.throws(()=>read('pes2d',[big],{points:101,points2:101}));
  assert.throws(()=>read('neb',[big,{...big,atoms:[...big.atoms.slice(0,-1),...point(101).atoms]}],{images:41,steps:500}));
  await assert.rejects(runPath(end,read('diffusion',[f,end]),{frames:[f,end]}),/首帧/);
});

test('cancellation also stops hidden Dimer tip evaluations, without reporting completion',async()=>{
  const ctl=new AbortController(),f=point(.1);
  const progress=[];let count=0;
  await assert.rejects(runPath(f,read('dimer',[f]),{
    signal:ctl.signal,progress:info=>progress.push(info.fraction),
    evaluate(frame){if(++count===2)ctl.abort();return well(frame);}
  }),{name:'AbortError'});
  assert.equal(count,2);assert.ok(progress.every(p=>p<1));
});

test('reject stale predictions and non-finite forces even on unsaved Dimer tips',async()=>{
  const input=[point(.1)];
  await assert.rejects(run('diffusion',pair,{},()=>well(point(-1))),/不匹配/);
  await assert.rejects(run('dimer',input,{},frame=>{
    const r=well(frame);
    if(frame.atoms[0].position[0]!==.1)r.forces[0][0]=NaN;
    return r;
  }),/逐原子力/);
});

test('real NEP89 SiC in every mode links observations to archived structures, energies and forces',async()=>{
  const f=checkFrame('nep89'),end=structuredClone(f);
  end.atoms[0].position[0]+=.15;
  for(const task of Object.keys(pathTasks)){
    const frames=['neb','cineb','diffusion'].includes(task)?[f,end]:[f];
    const settings=readTask({task,model:'nep89',steps:1,images:4,points:3,points2:2},f,{frames});
    const progress=[];
    const run=await runPotentialTask(f,settings,{frames,progress:info=>progress.push(info.fraction)});
    assert.equal(progress.at(-1),1);
    assert.ok(progress.every((p,i)=>!i||p>=progress[i-1]));
    const p=await openResult(await resultArchive(resultFromRun(run,f)));
    assert.deepEqual(p.settings,settings);assert.deepEqual(p.tables,run.tables);
    assert.equal(p.segments[0].status,run.summaries[0].status);
    const table=p.tables.path??p.tables.dimer??p.tables.pes;
    assert.equal(table.rows.length,p.rows.length);
    for(const [i,row] of p.rows.entries()){
      assert.equal(table.rows[i][0],i);assert.equal(row.image,i);
      const ref=await calculate(row.frame,{model:'nep89'});
      close(row.energy,ref.energy);
      assert.deepEqual(row.forces,ref.forces);
    }
  }
});

test('POSCAR endpoint imports preserve the short branch past the cell edge',async()=>{
  const frames=['0.1','0.9'].map(x=>inputFrame(inputSource('POSCAR',
    ['Si','1','6 0 0','0 6 0','0 0 6','Si','2','Direct',x+' 0 0','0.25 0.25 0.25'].join('\n')),1).frame);
  const run=await runPath(frames[0],read('diffusion',frames,{images:3}),{frames});
  const packet=resultFromRun(run,frames[0]);
  close(packet.rows[0].frame.atoms[0].position[0],.6);
  close(packet.rows[1].frame.atoms[0].position[0],0);
  close(packet.rows[2].frame.atoms[0].position[0],-.6);
  close(packet.rows[2].reactionDistance,1.2);
});

test('site maps preserve descending-axis frame references and never fill gaps with synthetic predictions',async()=>{
  const {energyGrid}=await import('../web/structure/potential-surface-map.mjs');
  const p={settings:{mode:'pes2d',axis:'x',axis2:'z'},rows:[{},{},{},{}],tables:{
    pes:{columns:['frame','x_A','y_A','energy_eV','delta_eV'],rows:[
      [0,.2,.5,-7,1],[1,-.2,.5,-6,2],[2,.2,-.5,-8,0],[3,-.2,-.5,-4,4]]}}};
  const map=energyGrid(p);
  assert.deepEqual(map.xs,[-.2,.2]);assert.deepEqual(map.ys,[-.5,.5]);assert.equal(map.cells[1][0].index,1);
  assert.equal(map.best.index,2);assert.equal(map.max,4);assert.deepEqual(map.labels,['X (Å)','Z (Å)']);
  p.tables.pes.rows[3][2]=.5;assert.equal(energyGrid(p),null);
  p.settings={mode:'adsorb2d',normal:'a'};
  p.tables={adsorption:{columns:['frame','u','v','relative_eV'],rows:[[1,0,0,.5],[2,.5,0,.2],[3,0,.5,0]]},
    rejected:{columns:['sample','atom','u','v'],rows:[[4,3,.5,.5],[5,3,.75,.5]]}};
  const ads=energyGrid(p);
  assert.equal(ads.cells[1][1],null);assert.equal(ads.cells[1][2],null);assert.equal(ads.byFrame.has(0),false);
  assert.deepEqual(ads.labels,['b','c']);
});
