import test from 'node:test';
import assert from 'node:assert/strict';
import {facePreset,viewDirection,orientedAxes,viewBasis,specifiedDirection,cameraRoll} from '../web/structure/visual/view-cube.mjs';

const pairs=[['right','left'],['top','bottom'],['front','back']];
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const unit=a=>a.map(x=>x/Math.hypot(...a));

test('six views preserve menu IDs and the camera side, including Cartesian fallback',()=>{
  const ids=new Set();
  for(const [i,pair] of pairs.entries())for(const [negative,face] of pair.entries()){
    const axis='abc'[i],xyz='XYZ'[i],prefix=negative?'-':'';
    const direct=facePreset(face,'lattice'),normal=facePreset(face,'normal'),cart=facePreset(face,'cartesian');
    assert.equal(direct.id,negative?'-'+axis:String(i));
    assert.equal(normal.id,prefix+(3+i));
    assert.equal(cart.id,prefix+xyz);
    assert.equal(normal.label,(negative?'−':'+')+axis+'*');
    assert.equal(viewDirection(direct.id,null),undefined);
    assert.equal(viewDirection(normal.id,null),undefined);
    assert.deepEqual(viewDirection(cart.id,null),[0,1,2].map(j=>j===i?(negative?-1:1):0));
    for(const p of [direct,normal,cart])ids.add(p.id);
  }
  assert.equal(ids.size,18);
  assert.equal(viewDirection(''),undefined);
  assert.equal(viewDirection('-0'),undefined);
});

test('both normal signs use the correct lattice half-space in a skew cell of either handedness',()=>{
  for(const flip of [1,-1]){
    const cell=[[7,2,1],[2,8,-1],[1,4,flip*8]];
    const original=structuredClone(cell);
    for(const [i,pair] of pairs.entries())for(const [negative,face] of pair.entries()){
      const sign=negative?-1:1;
      const ray=viewDirection(facePreset(face,'lattice').id,cell);
      const n=viewDirection(facePreset(face,'normal').id,cell);
      assert.ok(Math.abs(dot(ray,unit(cell[i]))-sign)<1e-12);
      assert.ok(Math.abs(dot(n,n)-1)<1e-12);
      for(const [j,v] of cell.entries()){
        if(j!==i)assert.ok(Math.abs(dot(n,unit(v)))<1e-12);
      }
      assert.ok(dot(n,ray)>0&&dot(n,ray)<.99999);
    }
    assert.deepEqual(cell,original);
  }
  assert.equal(viewDirection('-3',[[1,0,0],[0,1,0],[0,2,0]]),undefined);
});

test('roll is fixed by the up projection, not a second independent screen angle',()=>{
  const unitCell=[[1,0,0],[0,1,0],[0,0,1]];
  for(const cell of [unitCell,[[12,2,1],[-3,12,2],[2,1,12]],[[2,0,0],[1,2,0],[0,0,-3]]]){
    for(const id of ['0','-a','1','-b','2','-c','3','-4','5','X','-Y','Z']){
      const [right,up,eye]=viewBasis(id,cell).orientation;
      assert.ok(dot(eye,viewDirection(id,cell))>1-1e-10);
      for(const v of [right,up,eye])assert.ok(Math.abs(dot(v,v)-1)<1e-12);
      for(const [a,b] of [[right,up],[right,eye],[up,eye]])assert.ok(Math.abs(dot(a,b))<1e-10);
      for(const direction of cell){
        const basis=orientedAxes(eye,direction);
        if(!basis){assert.ok(Math.abs(dot(unit(direction),eye))>1-1e-10);continue;}
        const [x,y,z]=basis;
        assert.ok(Math.abs(dot(x,direction))<1e-9);
        assert.ok(dot(y,direction)>0);
        assert.ok(dot(z,eye)>1-1e-10);
        assert.ok(x[0]*(y[1]*z[2]-y[2]*z[1])+x[1]*(y[2]*z[0]-y[0]*z[2])+x[2]*(y[0]*z[1]-y[1]*z[0])>.999999);
      }
    }
    assert.equal(viewBasis('2',cell,'-c').fallback,true);
  }
  assert.equal(viewBasis('2',unitCell).upId,'1');
  assert.equal(viewBasis('2',null),undefined);
  assert.equal(viewBasis('Y',null).upId,'-Z');
  assert.equal(orientedAxes([1,0,0],[-1,1e-12,0]),undefined);
});

test('specified [uvw], (hkl), and Cartesian directions use the correct cell geometry',()=>{
  const cell=[[4,0,0],[1,3,0],[0,0,2]];
  const uvw=specifiedDirection('uvw',[1,1,0],cell);
  assert.ok(Math.abs(dot(uvw,unit([5,3,0]))-1)<1e-12);
  const hkl=specifiedDirection('hkl',[1,0,0],cell);
  assert.ok(Math.abs(dot(hkl,unit([3,-1,0]))-1)<1e-12);
  assert.ok(Math.abs(dot(hkl,cell[1]))<1e-12);
  assert.ok(Math.abs(dot(hkl,cell[2]))<1e-12);
  const xyz=specifiedDirection('xyz',[1,2,2],null);
  assert.deepEqual(xyz,[1/3,2/3,2/3]);
  assert.equal(specifiedDirection('uvw',[0,0,0],cell),undefined);
  assert.equal(specifiedDirection('hkl',[1,0,0],null),undefined);
});

test('parallel requested directions are rejected and camera roll preserves view side',()=>{
  const side=[0,0,1];
  assert.equal(orientedAxes(side,[0,0,4]),undefined);
  const basis=orientedAxes(side,[0,1,0]);
  const [right,up,eye]=cameraRoll(basis,90);
  assert.ok(Math.abs(dot(eye,side)-1)<1e-12);
  assert.ok(Math.abs(dot(right,[0,-1,0])-1)<1e-12);
  assert.ok(Math.abs(dot(up,[1,0,0])-1)<1e-12);
  assert.equal(cameraRoll(basis,NaN),undefined);
});

test('index comparison uses lengths, sign and the current projected axes',async()=>{
  const {indexComparison}=await import('../web/structure/visual/view-cube.mjs');
  const cell=[[2,0,0],[1,1,0],[0,0,-4]],axes=orientedAxes([1,0,0],[0,1,0]);
  const a=indexComparison(cell,[1,0,0],axes);
  assert.ok(Math.abs(a.spacing-Math.SQRT2)<1e-12);
  assert.ok(Math.abs(a.angle-45)<1e-12);
  assert.deepEqual(a.ray,[0,0,1]);
  assert.ok(Math.abs(a.plane[1]+Math.SQRT1_2)<1e-12);
  assert.equal(indexComparison(cell,[0,0,-2]).spacing,2);
  assert.equal(indexComparison(cell,[0,0,-2]).hkl[2],1);
  assert.equal(indexComparison(cell,[0,0,0]),undefined);
  assert.equal(indexComparison(cell,[0,0,0.5]),undefined);
  assert.equal(indexComparison([[1,0,0],[2,0,0],[0,0,1]],[1,0,0]),undefined);
});
