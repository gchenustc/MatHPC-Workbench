import test from 'node:test';
import assert from 'node:assert/strict';
import {facePreset,viewDirection} from '../web/structure/visual/view-cube.mjs';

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
