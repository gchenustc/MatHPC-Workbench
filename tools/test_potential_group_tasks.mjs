import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {createQueue} from '../web/structure/potential-queue.mjs';
import {runPotentialTask} from '../web/structure/potential-engine.mjs';
import {checkFrame} from '../web/structure/potential-check.mjs';
import {sourceFor} from '../web/structure/potential-sources.mjs';
import {readTask} from '../web/structure/potential-tasks.mjs';
import {comparisonArchive,openResultOrComparison} from '../web/structure/potential-comparison-output.mjs';

import {summarizeComparison} from '../web/structure/potential-comparison.mjs';
import {overlayData,memberTrace,summaryLocation} from '../web/structure/potential-comparison-traces.mjs';
import {comparisonWindows,summarizeWindow,windowTable} from '../web/structure/potential-comparison-window.mjs';
import {resultTables} from '../web/structure/potential-results.mjs';
import {potentialMdStudy} from '../web/structure/potential-md-study.mjs';
import {makeCurve,chartOptions} from '../web/structure/potential-curves.mjs';
import {mdStatistics} from '../web/structure/md-statistics.mjs';
import {statisticsDat} from '../web/structure/md-study.mjs';

const en=(_,english)=>english;
const models=['nep89','mattersim'];
const root=process.env.RDT_MODEL_FIXTURES;
const missing=models.filter(id=>!root||!existsSync(join(root,sourceFor(id).fixture)));
const skip=missing.length?'Set RDT_MODEL_FIXTURES to your local model fixture directory':false;
const frame=checkFrame('nep89');
frame.origin=[0,0,0];
frame.atoms.forEach((atom,index)=>{atom.id=index+1;});
const taskInputs=[
  ['relax',{task:'relax',steps:2,tolerance:1e-5}],
  ['npt',{task:'md',ensemble:'npt',steps:3,dt:.25,temperature:300,tauFs:10,seed:813,
    pressureGPa:.02,barostatInterval:1,volumeStep:.25}],
  ['protocol',{task:'protocol',dt:.25,tauFs:10,seed:813,barostatInterval:2,volumeStep:.25,stages:[
    {ensemble:'nve',steps:1,temperature:300},
    {ensemble:'nvt',steps:2,temperature:300,endTemperature:400},
    {ensemble:'npt',steps:5,temperature:400,endTemperature:350,startPressure:0,endPressure:10},
    {ensemble:'npt',steps:4,temperature:350,endTemperature:300,startPressure:10,endPressure:-2}
  ]}],
  ['scan',{task:'scan',points:3,minPercent:98,maxPercent:102,externalGPa:0}]
];
const sameGeometry=(a,b)=>assert.deepEqual(
  {cell:a.cell,origin:a.origin,pbc:a.pbc,atoms:a.atoms.map(x=>({id:x.id,element:x.element,position:x.position}))},
  {cell:b.cell,origin:b.origin,pbc:b.pbc,atoms:b.atoms.map(x=>({id:x.id,element:x.element,position:x.position}))});

for(const [label,input] of taskInputs)test(`real ${label} multi-potential group uses one shared start and reopens from ZIP`,{skip},async()=>{
  const start=structuredClone(frame);
  const settings=models.map(model=>readTask({...input,model},start,{frames:[start]}));
  const queue=createQueue({executor:(request)=>runPotentialTask(request.frame,request.settings,{frames:request.frames})});
  const jobs=queue.enqueueGroup({frame:start,settings});
  await new Promise(resolve=>queue.subscribe(()=>{
    if(jobs.every(job=>['done','failed'].includes(job.state)))resolve();
  }));
  for(const job of jobs)assert.equal(job.state,'done',job.error?.stack);

  const group=await queue.comparison(jobs[0].group.id);
  assert.deepEqual(group.group.models.map(model=>model.id),models);
  assert.deepEqual(group.shared.settings,settings[0]&&Object.fromEntries(
    Object.entries(settings[0]).filter(([key])=>key!=='model')));
  for(const [i,entry] of group.entries.entries()){
    assert.equal(entry.packet.models[0].id,models[i]);
    sameGeometry(entry.packet.initial,start);
    if(label!=='scan')sameGeometry(entry.packet.rows[0].frame,start);
  }

  const saved=await comparisonArchive(group,'results');
  const reopened=await openResultOrComparison(saved);
  assert.deepEqual(reopened.group.models.map(model=>model.id),models);
  assert.deepEqual(reopened.shared,group.shared);
  for(const [i,entry] of reopened.entries.entries()){
    assert.equal(entry.state,'done');
    assert.equal(entry.packet.models[0].id,models[i]);
    assert.deepEqual(entry.packet.settings,group.entries[i].packet.settings);
    assert.deepEqual(entry.packet.rows,group.entries[i].packet.rows);
    sameGeometry(entry.packet.initial,start);
  }
  // A summary click must land on a real sample, including when results are
  // loaded from an archive after all model workers have stopped.
  const ui={tr:en,english:true};
  for(const row of summarizeComparison(reopened).rows){
    const p=reopened.entries[row.index].packet,tables=resultTables(p);
    const options=chartOptions(ui,p,tables);
    for(const key of ['initialForceRms','lastMaxForce','deltaPerAtom','temperature','pressure','volumePerAtom']){
      const location=summaryLocation(reopened,row,key,en);
      if(!Number.isFinite(row[key])){assert.equal(location,null);continue;}
      const {index,trace}=location;
      assert.equal(index,key==='initialForceRms'?0:p.rows.length-1);
      const option=trace.comparison?trace:options.find(o=>o.key===trace.key);
      assert.ok(option,key+' missing a selectable quantity');
      assert.ok(option.label.includes(trace.unit),option.label);
      const chart=makeCurve(ui,p,tables,option,p.rows[index].segment);
      const hits=chart.curves.flatMap(c=>c.y.filter((_,k)=>c.refs[k]===index));
      assert.equal(hits.length,1,key);
      assert.ok(Math.abs(hits[0]-row[key])<1e-12*Math.max(1,Math.abs(row[key])),key+' in '+label);
    }
  }
  const overlay=overlayData(reopened);
  if(['npt','protocol'].includes(label)){
    for(const key of ['delta','drift','temperature','pressure','instantPressure','volume','maxForce']){
      const stages=comparisonWindows(reopened,overlay,key,overlay.series(key),en);
      assert.equal(stages.length,label==='protocol'?4:1,key);
      for(const range of stages){
        const summary=summarizeWindow(range,{},en);
        assert.equal(summary.identical,true);
        const expectedCount=label==='protocol'?[1,2,5,4][range.stage-1]:3;
        assert.equal(summary.common,expectedCount);
        assert.equal(windowTable(summary,true).trim().split('\n').length,2*expectedCount+1);
        for(const m of summary.rows){
          const {rows}=reopened.entries[m.member].packet;
          const expected=rows.filter(row=>row.step>0&&row.stage===range.stage);
          const field=key==='delta'?'energy':'totalEnergy';
          const values=expected.map(r=>key==='maxForce'?Math.max(...r.forces.map(f=>Math.hypot(...f))):
            key==='volume'?r.volume/r.frame.atoms.length:
            key==='delta'||key==='drift'?1000*(r[field]-rows[0][field])/r.frame.atoms.length:r[key]);
          assert.deepEqual(m.points.map(p=>p.index),expected.map(r=>r.index));
          assert.ok(Math.abs(values.reduce((s,v)=>s+v,0)/values.length-m.mean)<1e-9,key);
          assert.ok(Math.abs(Math.max(...values)-m.max.value)<1e-9,key);
        }
      }
    }
  }else assert.deepEqual(comparisonWindows(reopened,overlay,'delta',overlay.series('delta'),en),[]);
  if(label==='relax')for(const entry of reopened.entries)assert.ok(entry.packet.rows.length>=2);
  if(label==='npt')for(const [member,{packet:p}] of reopened.entries.entries()){
    assert.equal(p.settings.mode,'npt');
    assert.equal(p.rows.at(-1).timeFs,input.steps*input.dt);
    const d=overlayData(reopened),t=resultTables(p);
    for(const key of ['volume','drift','delta']){
      const trace=memberTrace(d,key,d.series(key),member,2,en);
      const plot=makeCurve({tr:en},p,t,trace,0);
      assert.equal(makeCurve({tr:en},p,t,trace,1),null);
      const m=potentialMdStudy(p,t,2,trace,en);
      assert.equal(m.initial,trace.key);
      const series=m.read(trace.key),values=plot.curves[0].y;
      assert.deepEqual([...series.y],values.slice(1));
      const {source,axis}=m;
      const result=mdStatistics({x:axis.x,y:series.y});
      const dat=statisticsDat({result,series,source,axis,view:'raw'});
      assert.ok(dat.includes('quantity=comparison.'+key));
      assert.equal(dat.includes('reference_archive_frame=0'),key!=='volume');
      assert.ok(dat.includes(key==='volume'?'Å³/atom':'meV/atom'));
      const energy=key==='delta'?'energy':'totalEnergy';
      for(const r of p.rows){
        const expected=key==='volume'?r.volume:1000*(r[energy]-p.rows[0][energy]);
        assert.ok(Math.abs(values[r.index]-expected/r.frame.atoms.length)<1e-9);
      }
    }
  }
  if(label==='protocol'){
    const [a,b]=reopened.entries;
    assert.deepEqual(a.packet.rows[0].frame.atoms.map(atom=>atom.velocity),b.packet.rows[0].frame.atoms.map(atom=>atom.velocity));
    for(const [i,entry] of reopened.entries.entries()){
      const {rows,tables}=entry.packet;
      assert.equal(rows.length,13);
      assert.deepEqual(tables,group.entries[i].packet.tables);
      assert.deepEqual(tables.stages.rows.map(x=>x.slice(0,5)),[[1,1,1,1,.25],[3,2,2,3,.75],[8,3,4,8,2],[12,4,9,12,3]]);
      assert.deepEqual(tables.barostat_trials.rows.map(x=>x.slice(0,5)),
        [[5,3,2,1.25,4],[7,3,4,1.75,8],[10,4,2,2.5,4],[12,4,4,3,-2]]);
      assert.equal(rows[8].volumeMove,0);
      for(const [idx,,,time,target,pressure,accepted] of tables.barostat_trials.rows){
        assert.ok(Number.isFinite(pressure));
        const x=rows[idx];
        assert.deepEqual([x.timeFs,x.targetPressure,x.instantPressure,x.volumeMove],[time,target,pressure,accepted?1:-1]);
      }
    }
  }
  if(label==='scan')for(const entry of reopened.entries)assert.equal(entry.packet.rows.length,input.points);
});
