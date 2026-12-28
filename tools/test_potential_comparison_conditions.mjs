import test from 'node:test';
import assert from 'node:assert/strict';
import {sameConditions,forceRms} from '../web/structure/potential-comparison.mjs';
import {overlayData} from '../web/structure/potential-comparison-traces.mjs';
import {energyOrder,displayFloor} from '../web/structure/potential-comparison-energy.mjs';

test('roundoff cannot choose an energy order or hide a genuine split',()=>{
  assert.equal(energyOrder([displayFloor,-displayFloor,0]),'near');
  assert.equal(energyOrder([0,-1]),'unclear');
  assert.equal(energyOrder([2,0,-1]),'mixed');
  assert.equal(energyOrder([3,.1]),'A');
  assert.equal(energyOrder([-3,-.1]),'B');
});

const frame=(pbc=[true,true,true])=>({
  origin:[0,0,0],cell:[[2,0,0],[0,2,0],[0,0,2]],pbc,
  atoms:[{element:'H',id:1,position:[0,0,0]}]
});
const row=(index,{charge,multiplicity, pbc, energy=-1-index, force=index+1, temperature=300+index}={})=>({
  index,step:index,timeFs:index,energy,totalEnergy:energy,temperature,
  charge,multiplicity,frame:frame(pbc),forces:[[force,0,0]],maxForce:force
});

test('missing charge and multiplicity mean neutral singlet; charge, spin and PBC are conditions',()=>{
  const a=row(0),neutral=row(0,{charge:0,multiplicity:1});
  assert.equal(sameConditions(a,neutral),true);
  for(const changed of [
    row(0,{charge:1}),
    row(0,{multiplicity:2}),
    row(0,{pbc:[true,false,true]})
  ])assert.equal(sameConditions(a,changed),false);
  assert.equal(sameConditions(row(0,{pbc:[false,false,false]}),row(0,{pbc:[false,false,false],charge:0,multiplicity:1})),true);
});

test('force RMS rejects each electronic or boundary condition mismatch',()=>{
  const reference=row(0,{force:1});
  assert.equal(forceRms(row(0,{force:3}),reference),2);
  for(const changed of [
    row(0,{charge:1,force:3}),
    row(0,{multiplicity:2,force:3}),
    row(0,{pbc:[true,false,true],force:3})
  ])assert.equal(forceRms(changed,reference),null);
});

test('overlay energy changes stop at a condition change while force and temperature remain measured',()=>{
  const models=[{name:'A'},{name:'B'}];
  const packets=[
    [row(0,{energy:-4,force:1,temperature:300}),row(1,{energy:-3,force:2,temperature:310})],
    [row(0,{energy:-8,force:3,temperature:320}),row(1,{energy:-7,charge:1,force:4,temperature:330})]
  ].map(rows=>({rows,segments:[{segment:0,start:0,count:2}]}));
  const batch={group:{models},entries:packets.map(packet=>({state:'done',packet}))};
  const data=overlayData(batch);
  assert.deepEqual(data.series('delta').map(c=>c.refs),[[0,1],[0]]);
  assert.deepEqual(data.series('delta').map(c=>c.y),[[0,1000],[0]]);
  assert.deepEqual(data.series('maxForce').map(c=>c.refs),[[0,1],[0,1]]);
  assert.deepEqual(data.series('maxForce').map(c=>c.y),[[1,2],[3,4]]);
  assert.deepEqual(data.series('temperature').map(c=>c.refs),[[0,1],[0,1]]);
  assert.deepEqual(data.series('temperature').map(c=>c.y),[[300,310],[320,330]]);
});

test('overlay energy changes also stop when multiplicity or PBC changes',()=>{
  const models=[{name:'A'},{name:'B'}];
  const changedRows=[
    [row(0),row(1,{multiplicity:2})],
    [row(0),row(1,{pbc:[true,false,true]})]
  ];
  const batch={group:{models},entries:changedRows.map(rows=>({state:'done',packet:{rows,segments:[{segment:0,start:0,count:2}]}}))};
  assert.deepEqual(overlayData(batch).series('delta').map(c=>c.refs),[[0],[0]]);
});
