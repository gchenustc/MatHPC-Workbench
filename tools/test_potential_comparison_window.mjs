import test from 'node:test';
import assert from 'node:assert/strict';
import {overlayData} from '../web/structure/potential-comparison-traces.mjs';
import {comparisonWindows,summarizeWindow,windowTable} from '../web/structure/potential-comparison-window.mjs';

const tr=(_,en)=>en;
const f={origin:[0,0,0],cell:[[5,0,0],[0,5,0],[0,0,5]],pbc:[true,true,true],
  atoms:[{element:'Si',id:1,position:[0,0,0]},{element:'Si',id:3,position:[1.35,1.35,1.35]}]};
function fixture(groups=[[0,1,2,3,4,5],[0,1,3,5]],common={}){
  const models=groups.map((_,i)=>({id:'id'+i,name:'model '+i,version:'v'+i,sha256:String(i+1).repeat(64)}));
  const mode=common.mode??'nvt';
  const entries=groups.map((steps,i)=>{
    const modelId=models[i].id;
    const rows=steps.map((step,index)=>({index,step,timeFs:step/2,segment:0,stage:null,modelId,frame:structuredClone(f),
      temperature:100*i+step*10,instantPressure:5-step,pressure:-step,volume:100+step,energy:5*i+.02*step,
      totalEnergy:5*i+.001*step,forces:[[0,0,0],[0,0,0]]}));
    return {state:'done',packet:{settings:{mode,model:modelId,dt:.5,seed:104,...common},rows,
      segments:[{segment:0,start:0,count:steps.length,modelId}]}};
  });
  return {group:{mode,models},entries};
}
function windows(b,key='temperature',segment=0){
  const d=overlayData(b,{segment});
  return comparisonWindows(b,d,key,d.series(key),tr);
}
const measure=(r,from=r.start,to=r.stop,paired=true)=>summarizeWindow(r,{from,to,paired},tr);
function decode(text){
  const [header,...lines]=text.trim().split('\n').map(line=>line.split('\t'));
  return lines.map(line=>{
    assert.equal(line.length,header.length);
    return Object.fromEntries(line.map((v,i)=>[header[i],v]));
  });
}
test('shared MD samples are the exact intersection of step and time, preserving member frame numbers',()=>{
  const b=fixture();
  const [r]=windows(b);
  assert.deepEqual([r.start,r.stop,r.title,r.available],[.5,2.5,'NVT',true]);
  const summary=measure(r);
  assert.equal(summary.common,3);assert.equal(summary.identical,false);
  const [a,c]=summary.rows;
  assert.equal(a.n,3);assert.equal(a.available,5);assert.equal(c.n,3);
  assert.deepEqual([a.mean,a.sd,a.min.value,a.max.value],[30,20,10,50]);
  assert.deepEqual([c.mean,c.sd,c.min.value,c.max.value],[130,20,110,150]);
  assert.deepEqual(a.points.map(p=>p.index),[1,3,5]);
  assert.deepEqual(c.points.map(p=>p.index),[1,2,3]);
  const all=measure(r,.5,2.5,false);
  assert.deepEqual(all.rows.map(m=>m.n),[5,3]);assert.equal(all.common,3);
  assert.equal(all.rows[0].sd,Math.sqrt(250));
  const narrow=measure(r,.75,2,false);
  assert.deepEqual(narrow.rows.map(m=>[m.first.t,m.last.t,m.n,m.mean]),[[1,2,3,30],[1.5,1.5,1,130]]);
  const one=measure(r,1.5,1.5);
  assert.ok(one.rows.every(m=>m.n===1&&m.sd===null));
  const table=decode(windowTable(one));
  assert.equal(table[0].sample_sd,'NA');assert.equal(table[0].first_frame,'4');assert.equal(table[1].last_frame,'3');
  assert.equal(table[0].seed,'104');assert.equal(table[0].model_sha256,b.group.models[0].sha256);
  assert.equal(table[0].quantity,'temperature_K');assert.equal(table[0].reference_frame,'NA');
  const pts=decode(windowTable(summary,true));assert.equal(pts.length,6);
  assert.deepEqual(pts.map(o=>[+o.frame,+o.step]),[[2,1],[4,3],[6,5],[2,1],[3,3],[4,5]]);
  assert.equal(pts[3].sampling,'exact_step_and_time');
});
test('do not interpolate or quietly change sampling when clocks, values or recorded coverage differ',()=>{
  const b=fixture([[0,1,3,5,7],[0,2,4,6,8]]);
  const [r]=windows(b);
  assert.deepEqual([r.start,r.stop],[1,3.5]);
  assert.throws(()=>measure(r),/No steps match/);
  assert.equal(measure(r,1,3.5,false).common,0);
  assert.throws(()=>measure(r,1.4,1.6,false),/A model has no/);
  for(const pair of [[.5,2],[1,4],[2,1],[NaN,2],[1,Infinity]])
    assert.throws(()=>measure(r,...pair),/Enter times/);
  const q=fixture([[0,1,2,3],[0,1,2,3]]);
  q.entries[1].packet.rows[2].temperature=null;
  const withGap=measure(windows(q)[0]);
  assert.deepEqual(withGap.rows.map(m=>[m.n,m.available,m.missing]),[[2,3,0],[2,2,1]]);
  const short=fixture([[0,1],[0,3,4]]);
  assert.equal(windows(short)[0].available,false);
  assert.throws(()=>measure(windows(short)[0]),/no time span/);
  const drift=fixture([[0,1,2,3],[0,1,2,3]]);
  drift.entries[0].packet.rows[2].timeFs+=1e-12;
  assert.equal(measure(windows(drift)[0]).common,2);
  drift.entries[0].packet.rows[2].timeFs=.5;
  assert.throws(()=>windows(drift),/Check time/);
});
test('relative changes retain the original zero after narrowing, without using unverified members',()=>{
  const b=fixture();
  b.entries.push({state:'unreadable',packet:b.entries[0].packet});
  b.entries.push({state:'cancelled'});
  for(const [key,min,unit] of [['delta',30,'meV/atom'],['drift',1.5,'meV/atom'],['volume',51.5,'Å³/atom']]){
    const summary=measure(windows(b,key)[0],1.5,2.5);
    assert.equal(summary.rows.length,2);assert.equal(summary.range.unit,unit);
    for(const m of summary.rows)assert.ok(Math.abs(m.min.value-min)<1e-9);
    assert.equal(decode(windowTable(summary))[0].reference_frame,key==='volume'?'NA':'1');
  }
  assert.equal(measure(windows(b,'pressure')[0]).rows[0].mean,-3);
  assert.equal(measure(windows(b,'instantPressure')[0]).rows[0].mean,2);
});
test('stages and restart checkpoints never enter a neighboring window, even when only one point was saved',()=>{
  const steps=[0,1,2,3,4,5];
  const b=fixture([steps,steps],{mode:'ensembleRun',ensemble:'npt',equilibration:2});
  for(const e of b.entries)for(const r of e.packet.rows)r.stage=r.step===0?0:r.step<=2?1:2;
  const phases=windows(b);
  assert.deepEqual(phases.map(s=>[s.stage,s.start,s.stop,s.production]),[[1,.5,1,false],[2,1.5,2.5,true]]);
  assert.equal(measure(phases[1]).rows[0].mean,40);
  const k=fixture([[2,3,4,5],[2,3,4,5]],{mode:'ensembleRun',start:'resume',ensemble:'npt',equilibration:2,
    steps:3,checkpoint:{version:1,step:5,checksum:'a'.repeat(64)}});
  for(const e of k.entries)for(const r of e.packet.rows)r.stage=r.step<=2?1:2;
  assert.deepEqual(windows(k).map(r=>[r.stage,r.start]),[[2,1.5]]);
  k.entries[1].packet.settings.checkpoint.step++;
  assert.throws(()=>windows(k),/initial conditions/);
  const p=fixture([steps,steps],{mode:'protocol',stages:[{mode:'nve',steps:1},{mode:'nvt',temperature:300,endTemperature:400,steps:4}]});
  for(const e of p.entries)for(const r of e.packet.rows)r.stage=r.step<=1?1:2;
  assert.deepEqual(windows(p).map(r=>[r.start,r.stop,r.driven]),[[.5,.5,false],[1,2.5,true]]);
  p.entries[1].packet.rows[3].stage=1;
  assert.throws(()=>windows(p),/Check time/);
});
test('replica identity is scoped to the selected run and duplicate references cannot be aggregated',()=>{
  const b=fixture([[0,1,2],[0,1,2]],{mode:'seedReplicas',seedList:[101,202],ensemble:'nve',equilibration:0});
  for(const {packet:p} of b.entries){
    for(const r of p.rows)r.stage=r.step?2:0;
    p.segments.push({...p.segments[0],segment:1,start:3});
    p.rows.push(...p.rows.map(r=>({...r,index:r.index+3,segment:1,temperature:r.temperature+500})));
  }
  const r=measure(windows(b,'temperature',1)[0]);
  assert.equal(r.rows[0].seed,202);assert.equal(r.rows[0].mean,515);
  assert.equal(r.rows[0].min.index,4);
  assert.equal(decode(windowTable(r))[0].segment,'2');
  const d=overlayData(b,{segment:1}),curves=d.series('temperature');
  assert.throws(()=>comparisonWindows(b,d,'temperature',[...curves,curves[0]],tr),/curves and original runs/);
  b.entries[1].packet.settings.seedList=[101,203];
  assert.throws(()=>windows(b,'temperature',1),/curves and original runs/);
});
test('static results, broken frame references and unsafe spreadsheet labels stay isolated',()=>{
  const b=fixture(),d=overlayData(b);
  assert.deepEqual(comparisonWindows(b,{...d,fixed:true},'temperature',d.series('temperature'),tr),[]);
  b.group.models[0].version=' =1+1\tlabel';
  assert.equal(decode(windowTable(measure(windows(b)[0])))[0].model_version,"' =1+1 label");
  b.entries[1].packet.rows[2].frame.atoms.reverse();
  assert.throws(()=>windows(b),/Check time/);
});


test('independent reference checks all 961 nonempty pairs of five-step recording masks',()=>{
  const all=[1,2,3,4,5];
  const mask=bits=>all.filter(step=>bits&(1<<(step-1)));
  for(let i=1;i<32;i++)for(let j=1;j<32;j++){
    const a=mask(i),b=mask(j),common=mask(i&j);
    const lo=Math.max(a[0],b[0]),hi=Math.min(a.at(-1),b.at(-1));
    const r=windows(fixture([[0,...a],[0,...b]]))[0];
    assert.equal(r.available,lo<=hi);
    if(lo>hi){assert.throws(()=>measure(r),/no time span/);continue;}
    for(const paired of [false,true]){
      const expected=[a,b].map(seq=>paired?common:seq.filter(k=>k>=lo&&k<=hi));
      const get=()=>measure(r,lo/2,hi/2,paired);
      if(expected.some(s=>!s.length)){
        assert.throws(get,/no measurements|No steps match/);continue;
      }
      const reported=get();
      assert.equal(reported.common,common.length);
      for(const [model,seq] of expected.entries()){
        const row=reported.rows[model];
        const vals=seq.map(k=>100*model+10*k);
        const mean=vals.reduce((x,y)=>x+y,0)/seq.length;
        assert.deepEqual(row.points.map(p=>p.step),seq);
        assert.ok(Math.abs(row.mean-mean)<1e-12);
        if(seq.length===1)assert.equal(row.sd,null);
        else assert.ok(Math.abs(row.sd-Math.sqrt(vals.reduce((v,x)=>v+(x-mean)**2,0)/(seq.length-1)))<1e-12);
      }
    }
  }
});
