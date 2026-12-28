import test from 'node:test';
import assert from 'node:assert/strict';
import {summaryLocation,memberTrace,overlaySegments,overlayData,overlayTable} from '../web/structure/potential-comparison-traces.mjs';
import {relativeEnergies,staticEnergySets} from '../web/structure/potential-comparison-energy.mjs';
const f=i=>({origin:[0,0,0],cell:null,pbc:[false,false,false],atoms:[{element:'H',id:1,position:[i,0,0]}]});
function fixture(){
  const models=[{name:'A'},{name:'B'},{name:'C'}];
  const entries=models.map((model,i)=>({state:'done',packet:{
    rows:[0,1,2,3,4,5].map((step,k)=>({frame:f(k),segment:k<4?0:1,step,index:k,timeFs:(k%4)*(.5+i/4),
      energy:k*.01+i*50,totalEnergy:k*.001+i,temperature:300+k,pressure:2,instantPressure:3,forces:[[0,0,k]]})),
    segments:[{segment:0,start:0,count:4},{segment:1,start:4,count:2}]
  }}));
  return {entries,group:{models,mode:'nve'},shared:{frames:[f(0)]}};
}
test('curves keep recorded time and frame references, reset energy differences between segments',()=>{
  const batch=fixture();
  assert.deepEqual(overlaySegments(batch),[0,1]);
  const a=overlayData(batch);
  assert.equal(a.axis,'timeFs');
  const curves=a.series('delta');
  assert.deepEqual(curves.map(c=>c.x),[[0,.5,1,1.5],[0,.75,1.5,2.25],[0,1,2,3]]);
  assert.ok(curves.every(c=>c.y.every((y,k)=>Math.abs(y-10*k)<1e-9)));
  assert.deepEqual(a.series('pressure')[0].y,[2,2,2,2]);
  assert.deepEqual(a.series('instantPressure')[0].y,[3,3,3,3]);
  assert.deepEqual(a.series('drift')[0].y,[0,1,2,3]);
  const old=overlayData(batch,{segment:1}),series=old.series('delta');
  assert.ok(series.every(c=>c.y[0]===0));
  assert.deepEqual(series[0].refs,[4,5]);
  const table=overlayTable(old,'delta',series).trim().split('\n');
  assert.equal(table.length,7);
  assert.equal(table[1],'1\t5\t5\t0\t0');
  assert.match(table[4],/^2\t6\t5\t0\.75/);
});
test('do not connect across gaps, time reversals, missing segments or incompatible site records',()=>{
  const b=fixture();
  b.entries[0].packet.rows[1].temperature=null;
  b.entries[1].packet.rows[2].timeFs=.25;
  b.entries[2]={state:'cancelled'};
  const curves=overlayData(b).series('temperature');
  assert.deepEqual(curves.map(c=>c.refs),[[0],[2,3],[0,1],[2,3]]);
  assert.equal(curves[0].markers,true);
  b.entries[0].packet.rows[2].frame.atoms[0].element='He';
  assert.deepEqual(overlayData(b).series('delta').filter(c=>!c.member).map(c=>c.refs),[[0,1],[3]]);
  b.entries[1].packet.segments.pop();
  assert.deepEqual(overlaySegments(b),[0]);
  assert.deepEqual(overlayData(b,{segment:1}).metrics,[]);
});
test('static inputs use discrete points and one shared reference selectable independently from trajectory segments',()=>{
  const b=fixture();b.group.mode='batch';b.shared.frames=Array.from({length:6},(_,i)=>f(i));
  const fixed=staticEnergySets(b)[0],d=overlayData(b,{fixed,reference:3});
  assert.equal(d.axis,'input');
  const curves=d.series('delta');
  assert.equal(curves.length,3);
  assert.ok(curves.every(c=>c.y[3]===0&&c.pointsOnly));
  assert.deepEqual(curves[0].x,[1,2,3,4,5,6]);
  assert.ok(overlayTable(d,'delta',curves).includes('1\t1\t4\t1\t-30'));
  assert.deepEqual(overlayData(b,{fixed,reference:7}).metrics,[]);
});

const en=(_,english)=>english;
test('a picked quantity retains its unit, original frame, reference and per-atom basis',()=>{
  const b=fixture();
  for(const e of b.entries)for(const row of e.packet.rows){
    row.volume=2*row.index+10;
    row.frame.atoms.push({...row.frame.atoms[0],id:2});row.forces.push([0,0,0]);
    row.residual=.2;
  }
  const d=overlayData(b,{segment:1});
  for(const id of ['temperature','maxForce','residual','instantPressure','pressure']){
    const selected=memberTrace(d,id,d.series(id),2,5,en);
    assert.equal(selected.key,id);
    assert.equal(selected.memberLabel,'03 · C');
    assert.equal(selected.comparison,undefined);
  }
  for(const [id,y] of [['volume',10],['delta',5],['drift',.5]]){
    const lines=d.series(id),choice=memberTrace(d,id,lines,1,5,en);
    const {comparison:c}=choice;
    assert.equal(choice.key,'comparison.'+id);
    assert.equal(c.segment,1);assert.equal(c.curves.length,1);
    assert.equal(c.reference,id==='volume'?null:4);
    assert.equal(c.xLabel,'Time (fs)');
    assert.equal(c.field.unit,id==='volume'?'Å³/atom':'meV/atom');
    assert.ok(Math.abs(c.values.get(5)-y)<1e-8);
    assert.equal(c.values.has(0),false);
    assert.equal(memberTrace(d,id,lines,1,2,en),null);
  }
});
test('fixed inputs preserve a nonzero reference and the eligible input numbers after a frame jump',()=>{
  const b=fixture();b.group.mode='batch';b.shared.frames=Array.from({length:6},(_,i)=>f(i));
  for(const e of b.entries)e.packet.rows[2].charge=1;
  const fixed=staticEnergySets(b)[0],d=overlayData(b,{fixed,reference:3});
  const c=memberTrace(d,'delta',d.series('delta'),0,0,en);
  assert.match(c.label,/ref\. frame 4.*meV\/atom/);
  assert.equal(c.comparison.values.get(0),-30);
  assert.deepEqual(c.comparison.curves[0].x,[1,2,4,5,6]);
  assert.equal(c.comparison.values.has(2),false);
  assert.equal(c.comparison.segment,null);
  assert.equal(memberTrace(d,'pressure',d.series('pressure'),1,1,en).comparison.xLabel,'Input number');
});
test('a repeated dynamics timestamp breaks the line even with distinct original frames',()=>{
  const b=fixture();b.entries[1].packet.rows[2].timeFs=.75;
  const d=overlayData(b),lines=d.series('temperature').filter(c=>c.member===1);
  assert.deepEqual(lines.map(c=>c.refs),[[0,1],[2,3]]);
});


test('a summary opens the measured frame and quantity, without confusing within-model and cross-model forces',()=>{
  const batch=fixture(),packet=batch.entries[2].packet;
  const row={state:'done',index:2,initialForceRms:2.5,lastMaxForce:5,pressure:3,temperature:305,volumePerAtom:15};
  const at=key=>summaryLocation(batch,row,key,en);
  const first=at('initialForceRms');
  assert.equal(first.index,0);assert.equal(first.trace.key,'comparison.initialForceRms');
  assert.match(first.trace.label,/vs A.*eV\/Å/);
  assert.deepEqual([...first.trace.comparison.values],[[0,2.5]]);
  assert.equal(first.trace.comparison.segment,null);
  for(const [key,curve] of [['lastMaxForce','maxForce'],['temperature','temperature'],['pressure','instantPressure']]){
    const dest=at(key);assert.equal(dest.trace.key,curve);assert.equal(dest.index,5);
    assert.equal(dest.trace.memberLabel,'03 · C');
  }
  packet.rows[5].timeFs=null;row.pressure=2;assert.equal(at('pressure').trace.key,'pressure');
  packet.rows[5].timeFs=1;
  packet.rows.forEach(r=>{r.volume=r.index+10;});
  const v=at('volumePerAtom');
  assert.equal(v.index,5);assert.equal(v.trace.unit,'Å³/atom');
  assert.deepEqual([...v.trace.comparison.values],[[4,14],[5,15]]);
  assert.equal(v.trace.comparison.segment,1);
  assert.equal(at('deltaPerAtom'),null);
  batch.entries[0].state='unreadable';assert.equal(at('initialForceRms'),null);
  batch.entries[2].state='removed';assert.equal(at('temperature'),null);
});
test('the B − A card preserves its signed unit, input subset and direction independently of the last frame',()=>{
  const batch=fixture();batch.group.mode='batch';batch.shared.frames=Array.from({length:6},(_,i)=>f(i));
  for(const e of batch.entries)e.packet.rows[2].multiplicity=3;
  const fixed=staticEnergySets(batch)[0],row={index:1,state:'done'};
  const jump=gap=>summaryLocation(batch,row,'pair',en,{fixed,gap});
  for(const [a,b] of [[4,1],[1,4]]){
    const gap=relativeEnergies(fixed,a,b)[1];
    const {index,trace}=jump(gap);
    assert.equal(index,b);assert.equal(trace.comparison.reference,a);
    assert.equal(trace.comparison.values.get(b),gap.meV);
    assert.equal(trace.unit,'meV/atom');
    assert.equal(trace.comparison.values.has(2),false);
    assert.equal(jump({...gap,index:0}),null);
    assert.equal(jump({...gap,a:2}),null);
  }
});
