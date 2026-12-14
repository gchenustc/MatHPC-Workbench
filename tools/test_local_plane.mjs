import {test} from 'node:test';
import assert from 'node:assert/strict';
import {measureLocalPlane} from '../web/structure/local-plane.mjs';
import {captureMeasurement,measurementTable,measurementStatus} from '../web/structure/pinned-measurements.mjs';

const make=(positions,periodic=true)=>({units:'angstrom',step:36,
  ...(periodic?{cell:[[10,0,0],[0,10,0],[0,0,10]],pbc:[true,true,true]}:{}),
  atoms:positions.map((position,i)=>({id:31+i,element:'Si',position:[...position]}))});
const data=[[1,1,2],[3,1,2],[1,3,2],[2,2,9]];
const pick=(...indices)=>indices.map(index=>({index,shift:[0,0,0]}));

test('three ordered sites define the positive normal; the foot lies on the unbounded plane',()=>{
  for (const s of [1e-100,1,1e100]) {
    const frame=make([[0,0,0],[s,0,0],[0,s,0],[4*s,7*s,3*s]],false);
    const face=measureLocalPlane(frame,pick(0,1,2));
    assert.deepEqual(face.normal,[0,0,1]);assert.equal(face.distance,undefined);
    const up=measureLocalPlane(frame,pick(0,1,2,3)),down=measureLocalPlane(frame,pick(0,2,1,3));
    assert.equal(up.distance,3*s);assert.equal(down.distance,-3*s);
    assert.deepEqual(up.foot,[4*s,7*s,0]);assert.deepEqual(down.foot,up.foot);
    assert.equal(measureLocalPlane(frame,pick(0,1,2),true).error,'periodic');
  }
});

test('the fourth point uses the A image, not a chained torsion or a fractional component wrap',()=>{
  const frame=make(data),marks=pick(0,1,2,3);
  const before=structuredClone({frame,marks});
  const direct=measureLocalPlane(frame,marks),mic=measureLocalPlane(frame,marks,true);
  assert.deepEqual({frame,marks},before);
  assert.equal(direct.distance,7);assert.equal(mic.distance,-3);
  assert.deepEqual(mic.foot,[2,2,2]);assert.deepEqual(mic.shifts[3],[0,0,-1]);
  frame.pbcKnown=[true,true,false];
  assert.equal(measureLocalPlane(frame,marks,true).distance,7,'unconfirmed axes are not wrapped');
});

test('near collinearity, ties and ill-conditioned periodic data are not measurable',()=>{
  const f=make(data),m=pick(0,1,2,3);
  f.atoms[2].position=[4,1+1e-13,2];
  assert.equal(measureLocalPlane(f,m).error,'collinear');
  f.atoms[2].position=[1,3,2];f.atoms[3].position=[2,2,7];
  assert.equal(measureLocalPlane(f,m,true).error,'ambiguous');
  assert.equal(measureLocalPlane(f,m,false).distance,5);
  assert.equal(captureMeasurement({frame:f,marks:m,mic:true,localPlane:true}),null);
  f.cell[1]=f.cell[0].slice();
  assert.equal(measureLocalPlane(f,m,true).error,'unreliable');
  assert.equal(measureLocalPlane(f,pick(0,1,9)).error,'invalid');
});

test('pinning a plane appends DAT metadata only to tables containing a plane',()=>{
  const frame=make(data),marks=pick(0,1,2,3);
  const h=captureMeasurement({frame,marks,mic:true,localPlane:true});
  const angle=captureMeasurement({frame,marks:marks.slice(0,3)});
  assert.equal(h.kind,'plane-height');assert.equal(h.value,-3);assert.equal(h.unit,'Å');
  const previous=measurementTable([angle]).split('\n')[0];
  assert.ok(previous.endsWith('measured_xyz'));
  const [header,row,other]=measurementTable([h,angle]).trim().split('\n');
  assert.equal(header,previous+'\tnormal_xyz\tfoot_xyz');
  assert.ok(row.endsWith('\t[0,0,1]\t[2,2,2]'));
  assert.ok(other.endsWith('\tnull\tnull'));
  assert.equal(measurementStatus(h,{frame}),'visible');
  frame.atoms[3].position[0]++;
  assert.equal(measurementStatus(h,{frame}),'changed');
});
