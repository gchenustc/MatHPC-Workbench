import {test} from 'node:test';
import assert from 'node:assert/strict';
import {symmetricEigen,hermitianEigen} from '../web/structure/potential-spectrum.mjs';

const close=(a,b,tol=1e-10)=>assert.ok(Math.abs(a-b)<=tol*Math.max(1,Math.abs(a),Math.abs(b)),`${a} != ${b}`);
function realChecks(A,{values,vectors},tol=2e-10){
  const n=A.length;
  assert.equal(values.length,n);assert.equal(vectors.length,n);
  for(let k=0;k<n;k++){
    const v=vectors[k];assert.equal(v.length,n);
    let residual=0;
    for(let i=0;i<n;i++)residual+=((A[i].reduce((s,x,j)=>s+x*v[j],0)-values[k]*v[i])**2);
    assert.ok(Math.sqrt(residual)<tol*Math.max(1,Math.max(...A.flat().map(Math.abs))));
    for(let j=0;j<n;j++)close(v.reduce((s,x,i)=>s+x*vectors[j][i],0),k===j?1:0,tol);
  }
  assert.deepEqual(values,[...values].sort((a,b)=>a-b));
}
function complexChecks(re,im,result,tol=3e-10){
  const n=re.length,scale=Math.max(1,...re.flat().map(Math.abs),...im.flat().map(Math.abs));
  assert.equal(result.values.length,n);assert.equal(result.vectors.length,n);
  for(let k=0;k<n;k++){
    const v=result.vectors[k];let residual=0;
    for(let i=0;i<n;i++){
      let rr=0,ri=0;
      for(let j=0;j<n;j++){
        rr+=re[i][j]*v.real[j]-im[i][j]*v.imag[j];
        ri+=re[i][j]*v.imag[j]+im[i][j]*v.real[j];
      }
      residual+=(rr-result.values[k]*v.real[i])**2+(ri-result.values[k]*v.imag[i])**2;
    }
    assert.ok(Math.sqrt(residual)<tol*scale);
    for(let j=0;j<n;j++){
      let rr=0,ri=0;
      for(let i=0;i<n;i++){
        rr+=v.real[i]*result.vectors[j].real[i]+v.imag[i]*result.vectors[j].imag[i];
        ri+=v.real[i]*result.vectors[j].imag[i]-v.imag[i]*result.vectors[j].real[i];
      }
      close(rr,k===j?1:0,tol);close(ri,0,tol);
    }
  }
  assert.deepEqual(result.values,[...result.values].sort((a,b)=>a-b));
}

test('analytic real symmetric eigenpairs and repeated eigenspaces',()=>{
  realChecks([[2,1],[1,2]],symmetricEigen([[2,1],[1,2]]));
  const repeated=symmetricEigen([[3,0,0],[0,3,0],[0,0,-1]]);
  realChecks([[3,0,0],[0,3,0],[0,0,-1]],repeated);
  assert.deepEqual(repeated.values,[-1,3,3]);
});

test('complex Hermitian eigenpairs, phases and repeated eigenvalues are orthonormal',()=>{
  const re=[[2,0],[0,2]],im=[[0,1],[-1,0]];
  const result=hermitianEigen(re,im);
  complexChecks(re,im,result);
  assert.deepEqual(result.values,[1,3]);
  const repeat=hermitianEigen([[4,0],[0,4]],[[0,0],[0,0]]);
  complexChecks([[4,0],[0,4]],[[0,0],[0,0]],repeat);
  assert.deepEqual(repeat.values,[4,4]);
});

test('deterministic dense matrices retain residual and orthogonality accuracy',()=>{
  const n=18,A=Array.from({length:n},(_,i)=>Array.from({length:n},(_,j)=>{
    const x=Math.sin((i+1)*17+(j+1)*31)*.2;
    const y=Math.sin((j+1)*17+(i+1)*31)*.2;
    return (x+y)/2+(i===j?i/7:0);
  }));
  realChecks(A,symmetricEigen(A),2e-10);
  const re=A.map(row=>row.slice()),im=Array.from({length:n},(_,i)=>Array.from({length:n},(_,j)=>
    i===j?0:Math.sin((Math.min(i,j)+2)*(Math.max(i,j)+3))*0.03*(i<j?1:-1)));
  complexChecks(re,im,hermitianEigen(re,im),4e-10);
});

test('supports the full 192 dimension and row-major typed input',()=>{
  const n=192,flat=new Float64Array(n*n);
  for(let i=0;i<n;i++)flat[i*n+i]=n-i;
  const result=symmetricEigen(flat);
  assert.equal(result.values.length,n);
  assert.deepEqual(result.values.slice(0,3),[1,2,3]);
  assert.deepEqual(result.values.slice(-3),[190,191,192]);
  assert.equal(result.vectors[0].length,n);
});

test('non-Hermitian, malformed, oversized and non-finite matrices reject',()=>{
  assert.throws(()=>symmetricEigen([[1,2],[0,1]]),/Hermitian/);
  assert.throws(()=>hermitianEigen([[1,1],[0,1]],[[0,0],[0,0]]),/Hermitian/);
  assert.throws(()=>hermitianEigen([[1,0],[0,1]],[[1,0],[0,0]]),/diagonal/);
  assert.throws(()=>symmetricEigen([[1,2,3],[2,3,4]]),/square/);
  assert.throws(()=>symmetricEigen([[Number.NaN]]),/finite/);
  const n=193,A=Array.from({length:n},(_,i)=>Array.from({length:n},(_,j)=>i===j?1:0));
  assert.throws(()=>symmetricEigen(A),/1–192/);
});

test('an eigensolver that fails to converge is rejected instead of returning a partial answer',()=>{
  assert.throws(()=>hermitianEigen([[1,1],[1,2]],[[0,0],[0,0]],{
    solver(){throw new Error('sweep limit reached');}
  }),/did not converge/);
  assert.throws(()=>symmetricEigen([[1,1],[1,2]],{
    solver(){return {values:[1,2],eigen:[new Float64Array(4),new Float64Array(4)]};}
  }),/did not converge/);
});
