import test from 'node:test';
import assert from 'node:assert/strict';
import {captureMeasurement,measurement,measurementStatus,measurementTable} from '../web/structure/pinned-measurements.mjs';

const frame=()=>({
  step:21,units:'angstrom',pbc:[true,false,false],origin:[0,0,0],
  cell:[[8,0,0],[1,7,0],[0,0,7]],
  atoms:[[1,1,2],[7,1,2],[7,2,2],[7,2,3]].map((position,i)=>({position,id:501+i,element:'Si'}))
});
const picks=[{index:0,shift:[0,0,0]},{index:1,shift:[-1,0,0]}];

test('pins are value snapshots: no references to picked shifts or live positions',()=>{
  const f=frame(),marks=structuredClone(picks);
  const pinned=captureMeasurement({frame:f,marks,ordinal:2,wrap:true});
  assert.equal(pinned.value,2);assert.equal(pinned.method,'direct');
  assert.deepEqual(pinned.points,[[1,1,2],[-1,1,2]]);
  const table=measurementTable([pinned]);
  marks[1].shift[0]=9;f.atoms[0].position[0]=42;
  assert.equal(measurementTable([pinned]),table);
  assert.equal(measurementStatus(pinned,{frame:f,ordinal:2}),'changed');
  assert.equal(measurementStatus(pinned,{frame:frame(),ordinal:2}),'visible');
});

test('frame, copy, identity and visibility guards do not rebind by ordinal alone',()=>{
  const context={frame:frame(),ordinal:2,draft:true,scope:4};
  const pin=captureMeasurement({...context,marks:picks});
  const status=opts=>measurementStatus(pin,{...context,...opts});
  assert.equal(status({ordinal:1}),'elsewhere');
  assert.equal(status({draft:false}),'elsewhere');
  assert.equal(status({scope:7}),'changed');
  assert.equal(status({changed:true}),'changed');
  assert.equal(status({preview:true}),'preview');
  assert.equal(status({shown:(_i,shift)=>shift[0]>=0}),'filtered');
  for (const mutate of [
    f=>f.atoms[0].id='501',f=>f.atoms[1].element='O',f=>f.atoms[1].position[2]+=1,
    f=>f.atoms.reverse(),f=>f.atoms.pop(),f=>f.step++,f=>f.cell[0][0]++,
    f=>f.pbc[0]=false,f=>f.units='native',f=>f.origin[1]+=2
  ]) {
    const f=frame();mutate(f);
    assert.equal(status({frame:f}),'changed',String(mutate));
  }
  assert.equal(status({frame:frame()}),'visible');
});

test('reject incomplete picks, missing IDs, invalid shifts and undefined torsion',()=>{
  const f=frame(),get=marks=>captureMeasurement({frame:f,marks});
  assert.equal(get(picks.slice(0,1)),null);
  assert.equal(get([picks[0],picks[0]]),null);
  assert.equal(get([picks[0],{index:-1}]),null);
  assert.equal(get([picks[0],{index:1,shift:[0,.5,0]}]),null);
  assert.equal(captureMeasurement({frame:f,ordinal:-1,marks:picks}),null);
  f.atoms[2].position=[8,1,2];
  assert.equal(get(f.atoms.map((_,index)=>({index}))),null);
  delete f.atoms[1].id;
  assert.equal(get(picks),null);
});

test('DAT preserves declared length scale, image choices and opaque IDs in a single line',()=>{
  const f=frame();
  f.units='native';f.sourceUnits='nm';f.atoms[0].id='=bad\t\nname';
  const first=captureMeasurement({frame:f,marks:picks});
  const second=captureMeasurement({frame:f,marks:[0,1,2].map(index=>({index})),mic:true});
  const rows=measurementTable([first,second]).trim().split('\n').map(s=>s.split('\t'));
  assert.equal(rows.length,3);
  assert.ok(rows.every(row=>row.length===rows[0].length));
  const value=(row,key)=>rows[row][rows[0].indexOf(key)];
  assert.equal(value(1,'unit'),'nm');
  assert.equal(value(2,'unit'),'°');assert.equal(value(2,'length_unit'),'nm');
  assert.equal(value(2,'method'),'MIC');
  assert.deepEqual(JSON.parse(value(1,'picked_shifts')),[picks[0].shift,picks[1].shift]);
  assert.deepEqual(JSON.parse(value(2,'atom_ids')),[f.atoms[0].id,502,503]);
  assert.deepEqual(JSON.parse(value(2,'atom_numbers')),[1,2,3]);
});

test('either near-collinear dihedral plane rejects decimal roundoff in direct and MIC readings',()=>{
  const marks=[0,1,2,3].map(index=>({index}));
  const decimals=[[0,0,0],[.1,.2,.3],[.3,.6,.9],[0,1,0]]; // C = 3 B exactly in the file.
  const tilt=h=>[[0,0,0],[1,0,0],[2,h,0],[2,h,1]];
  for(const points of [decimals,tilt(1e-12)]) for(const order of [points,[...points].reverse()]) {
    const f=frame();
    order.forEach((p,i)=>f.atoms[i].position=p);
    assert.ok(Number.isNaN(measurement(order)));
    for(const mic of [false,true])assert.equal(captureMeasurement({frame:f,marks,mic}),null);
  }
  for(const scale of [1e-120,1,1e120]) {
    const scaled=points=>points.map(p=>p.map(x=>x*scale));
    assert.ok(Number.isNaN(measurement(scaled(decimals))));
    for(const sign of [-1,1])assert.ok(Math.abs(measurement(scaled(tilt(sign*1e-6)))-sign*90)<1e-9);
  }
});
