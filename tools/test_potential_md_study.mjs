import test from 'node:test';
import assert from 'node:assert/strict';
import {readTask} from '../web/structure/potential-tasks.mjs';
import {runPotentialTask} from '../web/structure/potential-engine.mjs';
import {openResult,resultArchive,resultFromRun,resultTables} from '../web/structure/potential-results.mjs';
import {methodSettings,runStudy} from '../web/structure/potential-research.mjs';
import {potentialMdStudy,hasDynamicsSeries} from '../web/structure/potential-md-study.mjs';
import {chartOptions,makeCurve} from '../web/structure/potential-curves.mjs';
import {columnLabel} from '../web/structure/potential-data-view.mjs';
import {outputFiles} from '../web/structure/potential-output.mjs';
import {potentialReport} from '../web/structure/potential-report.mjs';
import {velocityStart} from '../web/structure/potential-start-view.mjs';
import {statisticsDat} from '../web/structure/md-study.mjs';
import {mdStatistics} from '../web/structure/md-statistics.mjs';
import {potentials,pressureFactor} from '../web/structure/energy-calculator.mjs';

const tr=(zh,en)=>en;
const f={units:'angstrom',cell:[[5,0,0],[0,5,0],[0,0,5]],origin:[0,0,0],pbc:[true,true,true],
  atoms:[{id:17,position:[0,0,0],element:'Si'},{id:5,position:[1.35,1.35,1.35],element:'Si'}]};
const settings={model:'nep89',steps:6,dt:.25,temperature:300,ensemble:'nvt',seed:21};
const pack=async result=>openResult(await resultArchive(resultFromRun(result,f)));
const run=(task,v={})=>runPotentialTask(f,readTask({...settings,...v,task},f)).then(pack);
const study=(p,index=0,key='temperature')=>potentialMdStudy(p,resultTables(p),index,
  typeof key==='string'?{key}:key,tr);
const stats=(m,key=m.initial,options={})=>mdStatistics({x:m.axis.x,y:m.read(key).y},{driven:m.driven,cumulative:m.read(key).cumulative,...options});
const dat=(m,key=m.initial,view='raw',options)=>statisticsDat({source:m.source,axis:m.axis,series:m.read(key),
  result:stats(m,key,options),view});
const rows=text=>text.trim().split('\n').filter(line=>!line.startsWith('#')).map(line=>line.split('\t').map(Number));
const near=(a,b,t=1e-9)=>assert.ok(Math.abs(a-b)<=t*Math.max(1,Math.abs(b)),a+' != '+b);

test('NEP89 NVT archive: match every plotted channel and preserve zero-based DAT and one-based UI frame identities',async()=>{
  const p=await run('md'),t=resultTables(p),m=study(p,3,'targetTemperature');
  assert.equal(m.initial,'temperature');assert.equal(m.sections,null);
  assert.ok(!m.channels.some(c=>c.id.startsWith('target')));
  assert.match(m.read('temperature').note,/per-frame observations/);
  assert.equal(m.read('energy').note,undefined);
  assert.deepEqual([...m.axis.x],[.25,.5,.75,1,1.25,1.5]);
  assert.equal(m.axis.unit,'fs');assert.equal(m.describe(0),'Frame 2 · step 1');
  assert.equal(m.frameAt(3),4);assert.ok(m.read('temperature').y.some(v=>v!==300));
  const opts=chartOptions({tr},p,t);
  for(const channel of m.channels){
    const opt=opts.find(o=>o.key===channel.id);
    if(channel.id==='perAtom'){
      assert.deepEqual([...m.read(channel.id).y],p.rows.slice(1).map(r=>r.energy/2));
      continue;
    }
    assert.ok(opt,channel.id);
    const line=makeCurve({tr},p,t,opt,0).curves[0];
    assert.deepEqual([...m.read(channel.id).y],line.y.slice(1),channel.id);
  }
  const text=dat(m,'temperature','raw',{start:1,stop:4});
  assert.match(text,/# model=nep89 sha256=[a-f0-9]{64} segment=0 seed=21 stage=none/);
  assert.match(text,/source_frame\tsource_step\tarchive_frame/);
  for(const [k,row] of rows(text).entries()){
    const step=k+2;
    assert.deepEqual(row.slice(-3),[step+1,step,step]);near(row[2],p.rows[step].temperature);
    near(row[1],step*.25);
  }
  const blocks=rows(dat(m,'energy','blocks',{block:2}));
  assert.deepEqual(blocks.map(x=>x.slice(-2)),[[1,2],[3,4],[5,6]]);
  near(blocks[1][4],(p.rows[3].energy+p.rows[4].energy)/2);
});

test('anneal: contiguous stages are local clocks over absolute times, with changing targets kept descriptive',async()=>{
  const p=await run('anneal',{peakTemperature:900,endTemperature:100,steps:4,holdSteps:4,coolSteps:4});
  const first=study(p,4,'targetTemperature'),m=study(p,5,'temperature');
  assert.equal(first.driven,true);assert.equal(m.driven,false);assert.equal(m.sections.selected,'1');
  assert.deepEqual([...first.read('temperature').steps],[1,2,3,4]);
  assert.deepEqual([...m.read('temperature').steps],[5,6,7,8]);
  assert.equal(m.axis.x[0],1.25);assert.equal(m.frameAt(3),8);
  near(stats(m).avg,p.tables.stages.rows[1][5]);assert.notEqual(stats(m).avg,900);
  const cool=m.sections.select('2','temperature');
  assert.deepEqual([...cool.read('temperature').steps],[9,10,11,12]);assert.equal(cool.driven,true);
  assert.match(dat(cool),/recommendation=driven/);
  assert.match(dat(cool),/stage=3 mode=anneal driven=1/);
  const saved=cool.read('energy').y[0];
  p.rows[9].energy+=7;
  assert.equal(cool.read('energy').y[0],saved);
});

test('a controlled pressure ramp is not a stationary trajectory, even if a measured series passes stationarity checks',async()=>{
  const p=await run('load',{steps:40,barostatInterval:4,startPressure:0,endPressure:1});
  const m=study(p,0,'targetPressure');
  assert.equal(m.initial,'instantPressure');assert.equal(m.read('instantPressure').unit,'GPa');
  assert.notEqual(m.read('pressure').label,m.read('instantPressure').label);
  for(const [i,r] of p.rows.slice(1).entries()){
    near(m.read('pressure').y[i],r.pressure);
    near(m.read('instantPressure').y[i],r.instantPressure);
    assert.notEqual(r.pressure,r.instantPressure);
  }
  const values={x:m.axis.x,y:Float64Array.from(m.axis.x,(_,i)=>i%2)};
  assert.ok(mdStatistics(values).candidate);
  const restricted=mdStatistics(values,{driven:m.driven});
  assert.equal(restricted.reason,'driven');assert.ok(restricted.blocks.length);
  for(const key of ['sem','effective','g','tau','acf','candidate'])assert.equal(restricted[key],undefined);
});

test('volume-trial and setpoint curves select observed pressure across all saved stage samples',async()=>{
  const p=await run('load',{steps:8,barostatInterval:2,startPressure:0,endPressure:10});
  const t=resultTables(p),opts=chartOptions({tr},p,t);
  assert.equal(t.barostat_trials.rows.length,4);
  const trials=t.barostat_trials.rows.map(row=>row[5]);
  assert.deepEqual(trials,p.rows.filter(r=>r.volumeMove).map(r=>r.instantPressure));
  for(const metric of ['barostat_trials.target_GPa','barostat_trials.instant_GPa','displacement.pressure_GPa','stages.mean_P_GPa']){
    const o=opts.find(o=>o.metric===metric);
    assert.ok(o,metric);
    const m=study(p,0,o),series=m.read(m.initial);
    assert.equal(m.initial,'instantPressure',metric);
    assert.deepEqual([...series.y],p.rows.slice(1).map(r=>r.instantPressure));
    assert.deepEqual([...series.steps],[1,2,3,4,5,6,7,8]);
    assert.equal(stats(m).reason,'driven');
    assert.match(series.note,metric.startsWith('barostat')?/all saved.*trial/i:/per-frame/i);
    assert.match(dat(m),/instantPressure/);
  }
  for(const metric of ['displacement.bath_K','stages.mean_K']){
    const m=study(p,0,opts.find(o=>o.metric===metric));
    assert.equal(m.initial,'temperature');
    assert.match(m.read(m.initial).note,/per-frame/i);
  }
});

test('MSD pressure is the target in curves, reports and selected exports without changing stored archive fields',async()=>{
  const p=await run('load',{steps:8,barostatInterval:2,startPressure:0,endPressure:10});
  const t=resultTables(p),old=structuredClone(t.displacement);
  assert.deepEqual(old.rows.map(x=>x.at(-1)),p.rows.map(r=>r.targetPressure));
  assert.notEqual(old.rows.at(-1).at(-1),p.rows.at(-1).instantPressure);
  assert.equal(old.columns.at(-1),'pressure_GPa');
  assert.equal(columnLabel('pressure_GPa',zh=>zh,'displacement'),'目标压力 (GPa)');
  assert.equal(columnLabel('pressure_GPa',tr,'phases'),'Pressure (GPa)');
  assert.match(chartOptions({tr},p,t).find(o=>o.metric==='displacement.pressure_GPa').label,/Target pressure/);
  const html=potentialReport(p,{english:true});
  assert.match(html,/Mean squared displacement[^<]*<\/h3>(?:(?!<\/table>)[^])*?Target pressure \(GPa\)/);
  const files=outputFiles(p,{properties:true},{properties:['displacement'],columns:{displacement:['pressure_GPa']}});
  const lines=files.find(x=>x.name==='analysis-displacement.dat').text.trim().split('\n');
  assert.equal(lines[0],'# frame\ttarget_GPa');
  assert.equal(lines.at(-1),'8\t10');
  assert.deepEqual((await openResult(await resultArchive(p))).tables.displacement,old);
});

test('protocol MSD follows the original start across stages without equilibrium statistics or gap bridging',async()=>{
  const p=await run('anneal',{steps:8,holdSteps:40,coolSteps:8,peakTemperature:500,endTemperature:280});
  const t=p.tables.displacement,key='displacement.MSD_A2';
  const opt=chartOptions({tr},p,resultTables(p)).find(o=>o.metric===key);
  const m=study(p,19,opt);
  assert.equal(m.initial,key);assert.equal(m.sections.selected,'1');assert.equal(m.driven,false);
  const series=m.read(key),original=t.rows.map(row=>row[2]);
  assert.equal(series.unit,'Å²');assert.match(series.note,/initial frame/i);
  assert.deepEqual([...series.y],original.slice(9,49));assert.ok(series.y[0]>0);
  const result=stats(m);
  assert.equal(result.reason,'cumulative');assert.equal(result.candidate,undefined);
  assert.equal(result.sem,undefined);assert.ok(!result.acf);
  assert.match(dat(m),/table=displacement column=MSD_A2/);
  assert.match(dat(m),/recommendation=cumulative/);
  const cool=m.sections.select('2',key);
  assert.deepEqual([...cool.read(key).y],original.slice(49));assert.equal(stats(cool).reason,'driven');
  const plot=()=>makeCurve({tr},p,resultTables(p),opt,0);
  const before=plot().curves;
  t.rows.reverse();assert.deepEqual(plot().curves,before);assert.deepEqual(study(p,19,opt).read(key).y,series.y);
  const [missing]=t.rows.splice(t.rows.findIndex(row=>row[0]===20),1);
  const gap=study(p,19,opt);
  assert.equal(stats(gap).missing,1);assert.ok(Number.isNaN(gap.read(key).y[11]));
  assert.equal(gap.frameAt(12),21);
  const refs=plot().curves.map(c=>c.refs);
  assert.ok(refs.some(r=>r.at(-1)===19));assert.ok(refs.some(r=>r[0]===21));
  for(const index of [0,1,3]){
    const row=missing.slice();row[index]++;
    t.rows.push(row);assert.throws(()=>study(p,19,opt),/inconsistent trajectory/);assert.equal(plot(),null);
    t.rows.pop();
  }
});

test('multi-seed packets: saved frames only, exact replica IDs, irregular final interval and a short warm-up',async()=>{
  const s=methodSettings(f,{...settings,task:'seedReplicas',seedList:[1,42],steps:30,equilibration:8,saveEvery:4});
  const p=await pack(await runStudy(f,s)),seg=p.segments[1];
  const m=study(p,seg.start,{table:'replica_trace',metric:'replica_trace.running_K'});
  assert.match(m.source,/Run 2 · Seed 42 · Production/);
  assert.equal(m.read('temperature').plotTitle,m.source);
  assert.equal(m.initial,'temperature');assert.equal(m.sections.selected,'1');
  assert.deepEqual([...m.read('temperature').steps],[12,16,20,24,28,30]);
  assert.deepEqual([...m.axis.x],[3,4,5,6,7,7.5]);assert.equal(stats(m).reason,'irregular');
  assert.equal(m.frameAt(0),seg.start+3);assert.equal(m.frameAt(5),p.rows.length-1);
  near(stats(m).avg,p.rows.slice(seg.start+3).reduce((sum,r)=>sum+r.temperature,0)/6);
  assert.notEqual(stats(m).avg,stats(study(p,0)).avg);
  const warm=m.sections.select('0','temperature');
  assert.deepEqual([...warm.read('temperature').steps],[4,8]);
  assert.throws(()=>stats(warm),/3/);assert.equal(warm.frameAt(0),seg.start+1);
  assert.match(dat(m),/segment=1 seed=42 stage=2/);
  assert.equal(velocityStart(p,1)?.first,seg.start);assert.equal(velocityStart(p,1)?.source,'fresh');
  assert.equal(velocityStart(p,1).row,p.rows[seg.start]);
  assert.doesNotMatch(potentialReport(p,{english:true}),/No independent initial velocities/);
  // v1 could store a zero-temperature initial draw despite a nonzero bath.
  p.settings.initialK=0;
  for(const part of p.segments)for(const atom of p.rows[part.start].frame.atoms)atom.velocity=[0,0,0];
  const old=await openResult(await resultArchive(p));
  assert.equal(velocityStart(old,1)?.source,'rest');
  const html=potentialReport(old,{english:true});
  assert.match(html,/No independent initial velocities/);
  assert.doesNotMatch(html,/Runs share only the initial geometry/);
  assert.match(potentialReport(old,{english:false}),/未独立抽取初速/);
  assert.ok(old.rows[0].warnings.includes('replicaCheck'));
});

test('advanced NVE continuation excludes the duplicate checkpoint and retains absolute time and step',async()=>{
  const s=methodSettings(f,{...settings,task:'ensembleRun',ensemble:'nve',steps:8,saveEvery:2,initialK:300});
  const p=await pack(await runStudy(f,s));
  const resumed=methodSettings(f,{task:'ensembleRun',model:'nep89',start:'resume',steps:6,saveEvery:2},{packet:p});
  const next=await pack(await runStudy(f,resumed)),m=study(next,0);
  assert.equal(next.rows[0].step,8);assert.deepEqual([...m.axis.x],[2.5,3,3.5]);
  assert.deepEqual([...m.read('temperature').steps],[10,12,14]);assert.equal(m.frameAt(0),1);
  assert.equal(m.sections,null);
});

test('non-MD tasks and single-point partners never masquerade as independently integrated MD',async()=>{
  const p=await run('single');
  assert.equal(hasDynamicsSeries(p,0),false);assert.equal(study(p),null);
  const s=methodSettings(f,{...settings,task:'trajectoryWatch',ensemble:'nve',initialK:300,steps:12,watchEvery:3,saveEvery:2});
  const evaluate=(frame,{model})=>({modelId:model,modelDigest:potentials[model].digest,model:potentials[model].name,
    frame,energy:model==='nep89'?1:-500,forces:[[0,0,0],[0,0,0]],warnings:[]});
  const watch=await pack(await runStudy(f,s,{evaluate}));
  assert.equal(hasDynamicsSeries(watch,0),true);
  assert.equal(study(watch,watch.segments[1].start),null);
  assert.ok(study(watch).read('energy').y.every(y=>y===1));
});

test('mislabelled clocks, changed composition or model and inconsistent phase assignments are rejected',async()=>{
  const p=await run('protocol',{stages:[{ensemble:'nvt',temperature:300,endTemperature:300,steps:4},
    {ensemble:'nve',steps:4}]});
  assert.deepEqual([...study(p,5).read('temperature').steps],[5,6,7,8]);
  const tables=resultTables(p);
  for(const mutate of [r=>r.timeFs+=.01,r=>r.timeFs=null,r=>r.stage=2,r=>r.frame.atoms[0].element='B',
      r=>r.modelId='wrong',r=>r.step=0,r=>r.segment=2]){
    const copy=structuredClone(p);mutate(copy.rows[3]);
    assert.throws(()=>potentialMdStudy(copy,tables,0,{key:'temperature'},tr),/Check time/);
  }
});

const advanced=(ensemble,v={})=>packStudy({task:'ensembleRun',ensemble,...v});
async function packStudy(v){
  const config=methodSettings(f,{...settings,steps:16,equilibration:4,saveEvery:2,pressureGPa:1,...v});
  return pack(await runStudy(f,config));
}

test('historical zero-trial NPT packets retain raw bytes but use missing compressibility in derived exports',async()=>{
  const p=await advanced('npt',{steps:8,equilibration:5,barostatInterval:5,saveEvery:1});
  const t=p.tables.ensemble_stats,k=t.columns.indexOf('kappa_estimate_per_GPa');
  assert.equal(t.rows[0][k],null);
  t.rows[0][k]=0;
  p.rows.at(-1).warnings=['ensembleNoAcceptedCell'];
  const archive=await resultArchive(p),old=await openResult(archive);
  assert.equal(old.tables.ensemble_stats.rows[0][k],0);
  const tables=resultTables(old);
  assert.equal(tables.ensemble_stats.rows[0][k],null);
  const charts=chartOptions({tr},old,tables);
  assert.ok(!charts.find(c=>c.metric==='ensemble_stats.kappa_estimate_per_GPa'));
  const text=outputFiles(old,{properties:true}).find(f=>f.name==='analysis-ensemble_stats.dat').text;
  assert.equal(text.split('\n')[1].split('\t')[k],'NA');
  const html=potentialReport(old,{english:true});
  assert.match(html,/No cell trial occurred during production/);
  assert.doesNotMatch(html,/All production cell trials were rejected/);
  assert.deepEqual(await (await resultArchive(old)).arrayBuffer(),await archive.arrayBuffer());
});

test('ensemble snapshots keep static tensile stress separate from kinetic pressure, strains and the extended invariant',async()=>{
  for(const [ensemble,extra] of [['nvt',{thermostat:'nhc'}],['npt',{}],['nph',{}]]){
    const p=await advanced(ensemble,extra),t=resultTables(p),opts=chartOptions({tr},p,t);
    const selected=o=>potentialMdStudy(p,t,p.rows.length-1,o,tr);
    const m=selected(opts.find(o=>o.key==='stress0'));
    assert.equal(m.initial,'stress0');assert.equal(m.read('stress0').sign,'tension_positive');
    const axes=['xx','yy','zz','yz','xz','xy'];
    for(const [j,axis] of axes.entries()){
      const k='ensemble_cell.P_'+axis+'_GPa',o=opts.find(o=>o.metric===k);
      assert.equal(selected(o).initial,k);assert.equal(m.read(k).sign,'compression_positive');
      if(ensemble!=='nvt'){
        const load=opts.find(o=>o.metric==='ensemble_cell.external_P_'+axis+'_GPa');
        const observed=selected(load);
        assert.equal(observed.initial,k);assert.ok(!m.channels.some(c=>c.id===load.metric));
        assert.match(observed.read(k).note,/per-frame observations.*Compression is positive/);
        assert.doesNotMatch(observed.read('stress0').note,/per-frame observations/);
      }
      for(const [i,r] of p.rows.filter(r=>r.stage===2).entries()){
        near(m.read('stress'+j).y[i],r.stress['xyz'.indexOf(axis[0])]['xyz'.indexOf(axis[1])]*pressureFactor);
      }
    }
    for(const [i,r] of p.rows.filter(r=>r.stage===2).entries()){
      const sum=k=>axes.slice(0,3).reduce((total,axis,j)=>total+m.read(k(axis,j)).y[i],0);
      near(sum((_,j)=>'stress'+j)/3,-r.pressure);
      near(sum(axis=>'ensemble_cell.P_'+axis+'_GPa')/3,r.instantPressure);
      near(r.instantPressure-r.pressure,2*r.kineticEnergy*pressureFactor/(3*r.volume));
      const a=Math.hypot(...r.frame.cell[0]);near(m.read('ensemble_cell.a_A').y[i],a);
      near(m.read('ensemble_cell.green_xx').y[i],.5*((a/5)**2-1));
    }
    assert.match(dat(m),/table=stress column=xx_GPa sign=tension_positive/);
    assert.match(dat(m,'ensemble_cell.P_xy_GPa'),/column=P_xy_GPa sign=compression_positive/);
    if(ensemble!=='npt'){
      const field='ensemble_trace.drift_eV';
      assert.equal(selected(opts.find(o=>o.metric===field)).initial,field);
      const r=p.rows.at(-1),v=m.read('ensemble_trace.invariant_eV').y.at(-1);
      near(v,ensemble==='nph'?r.enthalpy+m.read('ensemble_trace.piston_eV').y.at(-1):
        r.totalEnergy+m.read('ensemble_trace.bath_eV').y.at(-1));
      near(m.read(field).y.at(-1),v-t.ensemble_trace.rows[0][t.ensemble_trace.columns.indexOf('invariant_eV')]);
    }
    for(const c of m.channels.filter(c=>c.table)){
      const o=opts.find(v=>v.metric===c.id||v.key===c.id);
      assert.ok(o,c.id);assert.ok(o.label.includes(c.label),o.label);
      const line=makeCurve({tr},p,t,o,0).curves[0];
      assert.deepEqual([...m.read(c.id).y],line.y.filter((_,i)=>p.rows[line.refs[i]].stage===2),c.id);
    }
  }
});

test('cumulative thermostat heat is descriptive only, with no equilibrium claim',async()=>{
  const p=await advanced('nvt',{steps:80}),k='ensemble_trace.heat_to_atoms_eV';
  const m=study(p,3,{table:'ensemble_trace',metric:k});
  assert.equal(m.initial,k);assert.equal(m.driven,false);
  const result=stats(m);assert.equal(result.reason,'cumulative');
  for(const name of ['sem','tau','effective','candidate'])assert.equal(result[name],undefined,name);
  assert.ok(result.blocks.length>1);assert.match(dat(m),/recommendation=cumulative/);
  assert.notEqual(stats(m,'temperature').reason,'cumulative');
});

test('sparse frame join survives row reorder, leaves gaps and refuses duplicate, shifted or mixed-up source records',async()=>{
  const p=await advanced('nph'),t=p.tables.ensemble_cell,key='ensemble_cell.height_A';
  const opt={table:'ensemble_cell',metric:key},m=study(p,4,opt);
  const curve=chartOptions({tr},p,resultTables(p)).find(o=>o.metric===key);
  let issue;
  const graph=()=>makeCurve({tr},p,resultTables(p),curve,0,msg=>{issue=msg;});
  const before=graph().curves;
  t.rows.reverse();assert.deepEqual(study(p,4,opt).read(key).y,m.read(key).y);
  assert.deepEqual(graph().curves,before);
  const [missing]=t.rows.splice(2,1),gap=study(p,4,opt);
  const k=[...gap.read(key).archiveFrames].indexOf(missing[0]);assert.ok(k>0);
  const split=graph().curves;
  assert.equal(split.length,2);assert.equal(split[0].refs.at(-1),missing[0]-1);assert.equal(split[1].refs[0],missing[0]+1);
  assert.ok(Number.isNaN(gap.read(key).y[k]));assert.equal(stats(gap).missing,1);
  assert.equal(gap.frameAt(k+1),missing[0]+1);assert.equal(gap.read(key).y[k+1],m.read(key).y[k+1]);
  t.rows.push(t.rows[0]);assert.throws(()=>study(p,4,opt),/duplicate frame IDs/);
  assert.equal(graph(),null);assert.match(issue,/duplicate frame IDs/);
  const other=study(p,4,'temperature');assert.equal(other.initial,'temperature');
  assert.match(other.notes.join(' '),/ensemble_cell/);assert.ok(!other.channels.some(c=>c.table==='ensemble_cell'));
  t.rows.pop();t.rows[0][t.columns.indexOf('step')]++;
  assert.throws(()=>study(p,4,opt),/inconsistent trajectory/);
  t.rows[0][t.columns.indexOf('step')]--;t.rows[0][t.columns.indexOf('time_fs')]+=.25;
  assert.throws(()=>study(p,4,opt),/inconsistent trajectory/);
  assert.ok(m.read(key).y.every(Number.isFinite));
});

test('a seed or replica ID copied from another run does not link by matching time alone',async()=>{
  const p=await packStudy({task:'seedReplicas',ensemble:'nvt',seedList:[11,24]});
  const t=p.tables.replica_trace,choice=chartOptions({tr},p,resultTables(p)).find(o=>o.metric==='replica_trace.running_K');
  const graph=()=>makeCurve({tr},p,resultTables(p),choice,0);
  const expected=graph().curves;
  assert.equal(expected.length,2);t.rows.reverse();assert.deepEqual(graph().curves,expected);
  for(const [column,value] of [['seed_id',11],['replica_id',1],['stage',1]]){
    const k=t.columns.indexOf(column),old=t.rows[0][k];
    t.rows[0][k]=value;
    assert.throws(()=>study(p,p.rows.length-1,choice),/trajectory references/);
    assert.equal(graph(),null);t.rows[0][k]=old;assert.deepEqual(graph().curves,expected);
  }
});
