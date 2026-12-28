import {test} from 'node:test';
import assert from 'node:assert/strict';
import {anisotropySurface,directionalYoungModulus} from '../web/structure/potential-anisotropy.mjs';

const isotropic=()=>[
  [200,100,100,0,0,0],
  [100,200,100,0,0,0],
  [100,100,200,0,0,0],
  [0,0,0,50,0,0],
  [0,0,0,0,50,0],
  [0,0,0,0,0,50]
];
const close=(a,b,tol=1e-9)=>assert.ok(Math.abs(a-b)<=tol*Math.max(1,Math.abs(a),Math.abs(b)),`${a} != ${b}`);

test('isotropic engineering-strain stiffness gives direction-independent E and sampled bounds',()=>{
  const model=anisotropySurface(isotropic());
  assert.equal(model.state,'positive');assert.equal(model.unit,'GPa');assert.equal(model.sampled,true);
  close(directionalYoungModulus(model.S,[1,0,0]),400/3);
  close(directionalYoungModulus(model.S,[1,2,3]),400/3);
  close(model.min,400/3);close(model.max,400/3);
  assert.equal(model.triangles.length,18*36*2);
});

test('anisotropic matrix changes modulus along crystal axes and returns ordered sampled extrema',()=>{
  const C=isotropic();C[0][0]=300;
  const model=anisotropySurface(C);
  const ex=directionalYoungModulus(model.S,[1,0,0]);
  const ey=directionalYoungModulus(model.S,[0,1,0]);
  assert.ok(ex>ey);close(ex,700/3);close(ey,140);
  assert.ok(model.min<=ey&&model.max>=ex);assert.ok(model.max>model.min);
});

test('the compliance contraction uses the specified Voigt direction vector and normalizes direction',()=>{
  const S=Array.from({length:6},(_,i)=>Array.from({length:6},(_,j)=>i===j?1/(i+1):0));
  const expected=9/(1+1/2+1/3+1/4+1/5+1/6);
  close(directionalYoungModulus(S,[1,1,1]),expected);
  close(directionalYoungModulus(S,[4,4,4]),expected);
});

test('non-positive-definite, asymmetric and malformed inputs do not produce a surface',()=>{
  const unstable=isotropic();unstable[0][0]=-10;
  assert.notEqual(anisotropySurface(unstable).state,'positive');
  const asymmetric=isotropic();asymmetric[0][1]+=20;
  assert.equal(anisotropySurface(asymmetric).state,'asymmetric');
  const singular=isotropic();singular[5][5]=0;
  assert.equal(anisotropySurface(singular).state,'singular');
  assert.throws(()=>anisotropySurface([[1,2],[2,1]]),/6 × 6/);
  assert.throws(()=>anisotropySurface(isotropic(),{latitude:3}),/resolution/);
});

test('direction checks reject zero, malformed and non-finite vectors',()=>{
  const S=anisotropySurface(isotropic()).S;
  assert.throws(()=>directionalYoungModulus(S,[0,0,0]),/nonzero/);
  assert.throws(()=>directionalYoungModulus(S,[1,2]),/three finite/);
  assert.throws(()=>directionalYoungModulus(S,[1,Number.NaN,0]),/three finite/);
});
