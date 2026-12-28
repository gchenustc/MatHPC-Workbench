import test from 'node:test';
import assert from 'node:assert/strict';
import {potentialReport} from '../web/structure/potential-report.mjs';
import {chartOptions,makeCurve,primaryCurve} from '../web/structure/potential-curves.mjs';
import {resultTables} from '../web/structure/potential-results.mjs';
import {reportFigure} from '../web/structure/potential-report-plot.mjs';
import {compareForces} from '../web/structure/energy-plan.mjs';

function packet(){
  const frame={atoms:[{element:'Si',position:[0,0,0]},{element:'Si',position:[2.35,0,0]}],pbc:[false,false,false]};
  const modelName='Demo model <img src=x onerror=alert(1)>';
  return {
    id:'synthetic-report',created:'2026-12-26T07:00:00.000Z',
    settings:{mode:'npt',temperature:300,pressureGPa:2},
    models:[{id:'demo',name:modelName,tag:'synthetic',version:'1.0',sha256:'a'.repeat(64)}],
    segments:[{segment:0,start:0,count:2,modelId:'demo',status:'completed <svg onload=alert(1)>'}],
    initial:frame,
    rows:[
      {index:0,segment:0,step:0,modelId:'demo',frame,energy:-4.2,forces:[[0.1,0,0],[-0.1,0,0]],temperature:295,instantPressure:1.8,targetTemperature:300,targetPressure:2,timeFs:0},
      {index:1,segment:0,step:5,modelId:'demo',frame,energy:-4.4,forces:[[0.05,0,0],[-0.05,0,0]],temperature:301,instantPressure:2.1,targetTemperature:300,targetPressure:2,timeFs:2.5}
    ],
    tables:{fit:{columns:['frame','<script>alert(1)</script>'],rows:[[0,0.1],[1,0.05]]}}
  };
}

test('renders a self-contained Chinese HTML report with charts, units, segments and collapsed table details',()=>{
  const html=potentialReport(packet());
  assert.match(html,/<!doctype html>/i);
  assert.match(html,/<html lang="zh-CN">/);
  assert.match(html,/通用势计算结果/);
  assert.match(html,/<svg\b/);
  assert.match(html,/eV\/Å/);
  assert.match(html,/Å³/);
  assert.match(html,/GPa \(compression positive\)/);
  assert.match(html,/300 K/);
  assert.match(html,/2 GPa/);
  assert.match(html,/completed &lt;svg onload=alert\(1\)&gt;/);
  assert.match(html,/&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html,/Demo model &lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(html,/<details><summary>/);
  assert.doesNotMatch(html,/<details\s+open/i);
});

test('supports English while remaining script free and independent of external assets',()=>{
  const html=potentialReport(packet(),{english:true});
  assert.match(html,/<html lang="en">/);
  assert.match(html,/<title>ML potential result<\/title>/);
  assert.match(html,/Print command to print or save as PDF/);
  assert.match(html,/@media print/);
  assert.match(html,/@media\(max-width:640px\)/);
  assert.doesNotMatch(html,/<script\b/i);
  assert.doesNotMatch(html,/<(?:img|link|iframe|object|embed)\b/i);
  assert.doesNotMatch(html,/<[^>]+\son(?:click|load|error)\s*=/i);
  assert.doesNotMatch(html,/javascript:/i);
});

test('offline run settings show the recorded controls and escape all values without embedding raw restart state',()=>{
  const p=packet();
  p.settings={...p.settings,start:'velocities',dt:.5,steps:5,tauFs:80,barostatInterval:5,volumeStep:.4,
    checkpoint:{rng:[9999456],checksum:'private-checkpoint'},payload:{path:'private-geometry.xyz'}};
  p.initial.atoms[0].element='<img onerror=oops>';
  const zh=potentialReport(p),en=potentialReport(p,{english:true});
  assert.match(zh,/计算条件/);
  assert.match(zh,/从结构导入/);
  assert.match(zh,/热浴目标<\/dt><dd>300 K/);
  assert.match(zh,/体积试探半宽<\/dt><dd>0\.4 %/);
  assert.match(en,/2 sites · 2 frames · 1 segment · 1 model\b/);
  assert.match(en,/Run settings/);
  assert.match(en,/Thermostat time<\/dt><dd>80 fs/);
  assert.match(en,/External pressure<\/dt><dd>2 GPa/);
  assert.match(en,/&lt;img onerror=oops&gt;/);
  for(const report of [zh,en]){
    assert.doesNotMatch(report,/private-checkpoint|9999456|private-geometry|<img\b|Sampling temperature|采样初温/);
    assert.match(report,/<details class="run-settings"><summary>/);
    assert.match(report,/::details-content\{display:block;content-visibility:visible/);
  }
});

test('offline summaries distinguish the imported NVE start from old inactive controls',()=>{
  const p=packet();
  p.settings={...p.settings,start:'velocities',mode:'nve',removeDrift:true,steps:5,dt:.5};
  for(const r of p.rows){delete r.targetTemperature;delete r.targetPressure;}
  const html=potentialReport(p,{english:true});
  const settings=html.match(/<details class="run-settings">([\s\S]*?)<\/details>/)?.[1];
  assert.match(settings,/NVE/);
  assert.match(settings,/Remove COM drift<\/dt><dd>Yes/);
  assert.doesNotMatch(settings,/Sampling temperature|300 K|pressure|GPa|[Tt]hermostat|[Bb]arostat/);
  p.settings={mode:'single'};
  assert.doesNotMatch(potentialReport(p),/undefined|NaN|Infinity/);
});

const en=(cn,english)=>english;
test('offline constraint records share ordered numbering, units and grouped masks without raw inputs',()=>{
  const p=packet();
  p.settings={mode:'relax',frozen:[{basis:'lattice',i:0,axes:[0,2]}],locks:[{idx:[1,0],target:2.35}],
    rules:[{kind:'distance',ids:[2,1],mode:'scan',lo:2.5,hi:2,points:3},
      {kind:'distance',ids:[1,2],mode:'spring',k:2,target:2.35},
      {kind:'combo',formula:'</dd><script>private-record</script>'}],
    checkpoint:{note:'private-checkpoint'}};
  const plain=html=>html.replace(/<\/?span>/g,'');
  const zh=plain(potentialReport(p)),en=plain(potentialReport(p,{english:true}));
  assert.match(zh,/#1 距离<\/dt><dd>原子 2 → 1 · 逐点优化 · 2.5 → 2 Å · 3 点/);
  assert.match(zh,/分数坐标 ac<\/dt><dd>原子 1/);
  assert.match(en,/#2 Distance<\/dt><dd>Sites 1 → 2 · Spring · 2.35 Å · k = 2 eV\/Å²/);
  assert.match(en,/Sites 2 → 1 · Target · 2.35 Å/);
  assert.match(en,/#3 Unavailable/);
  for(const html of [zh,en]){
    assert.equal(html.match(/class="run-group run-rules"/g)?.length,3);
    assert.doesNotMatch(html,/private-record|private-checkpoint|<script|<img/i);
  }
  p.settings.mode='single';
  assert.doesNotMatch(potentialReport(p),/class="run-group run-rules"/);
});

function curves(p){
  const t=resultTables(p),ui={tr:en},opts=chartOptions(ui,p,t);
  const primary=primaryCurve(p,opts);
  return {primary,curve:(key=primary)=>makeCurve(ui,p,t,opts.find(o=>o.key===key),0)};
}

test('separate missing values and keep source frame indices on force and pressure curves',()=>{
  const p=packet();
  p.rows.splice(1,0,{...p.rows[0],step:3,timeFs:1.5,index:1,instantPressure:null});
  p.rows[2].index=2;p.segments[0].count=3;
  const {curve}=curves(p),pressure=curve('instantPressure'),force=curve('maxForce');
  assert.deepEqual(pressure.curves.map(o=>o.refs),[[0],[2]]);
  assert.deepEqual(force.curves[0].x,[0,1.5,2.5]);
  assert.deepEqual(force.curves[0].y,[.1,.1,.05]);
  assert.equal(force.xLabel,'Time (fs)');
  assert.doesNotMatch(reportFigure(pressure,en),/Infinity|NaN/);
});

test('scans use converged relative energies and separate multi-rule observations by rule and component',()=>{
  const p=packet();
  p.settings.mode='relax';
  p.tables.constraint_scan={columns:['frame','target_A','value_A','objective_eV','restraint_eV','relative_eV','converged'],
    rows:[[0,1.8,1.8,4,0,1,1],[null,1.9,null,2,null,null,0],[1,2,2,3,0,0,1]]};
  p.tables.constraint_a={columns:['frame','rule','component','value_A'],
    rows:[[0,1,1,1.4],[0,1,2,3],[0,2,1,4],[1,1,1,1.3],[1,1,2,4],[1,2,1,5]]};
  const {curve,primary}=curves(p);
  assert.equal(primary,'constraint_scan.5');
  assert.deepEqual(curve().curves.map(s=>s.refs),[[0],[1]]);
  assert.deepEqual(curve('constraint_a.3').curves.map(s=>s.y),[[1.4,1.3],[3,4],[4,5]]);
  for(const row of p.tables.constraint_scan.rows)row[5]=null;
  assert.equal(curves(p).primary,'constraint_scan.3');
});

test('force comparison skips unmatched sites, and a missing pressure is not zero',()=>{
  const p=packet(),q=packet();
  q.rows[0].frame=structuredClone(q.rows[0].frame);
  q.rows[0].frame.atoms[1].position[0]+=.001;
  p.models.push({...p.models[0],name:'second model',id:'other'});
  p.segments.push({...p.segments[0],start:2,segment:1,modelId:'other'});
  p.rows.push(...q.rows.map((o,i)=>({...o,index:i+2,modelId:'other',segment:1})));
  assert.match(potentialReport(p,{english:true}),/Matched pairs 1 \/ 2/);
  assert.equal(compareForces({...p.rows[1],pressure:1.1},{...p.rows[3],pressure:null}).pressure,null);
  assert.deepEqual(curves(p).curve('relative').curves.map(c=>c.refs),[[0,1],[2,3]]);
});

test('offline SVG preserves isolated extrema in dense lines and escapes labels',()=>{
  const x=Array.from({length:15000},(_,i)=>i),y=x.map(i=>i===8542?1234:1);
  const svg=reportFigure({title:'<g>',xLabel:'<script>',curves:[{x,y,label:'<img>'}]},en);
  assert.match(svg,/1234/);
  assert.doesNotMatch(svg,/<script|<img|NaN|Infinity/);
  assert.ok(svg.length<175000);
  assert.equal(y.length,15000);
});
