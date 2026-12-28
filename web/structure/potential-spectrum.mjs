// Small dense eigensystems shared by real elastic and complex phonon matrices.
// Use the repository's converged cyclic Hermitian Jacobi kernel; its matrices
// are row-major and returned eigenvectors are columns of the rotated basis.
import {diagonalize,square} from './lattice-math.mjs';

const LIMIT=192;
const fail=message=>{throw new RangeError(message);};
const typed=value=>ArrayBuffer.isView(value)&&!(value instanceof DataView);

function unpack(matrix,name){
  if(!Array.isArray(matrix)&&!typed(matrix))fail(`${name} must be a square matrix`);
  let rows,n;
  if(matrix.length&& (Array.isArray(matrix[0])||typed(matrix[0]))){
    rows=Array.from(matrix,row=>Array.from(row));
    n=rows.length;
    if(rows.some(row=>row.length!==n))fail(`${name} must be square`);
    return {n,values:rows.flat()};
  }
  n=Math.sqrt(matrix.length);
  if(!Number.isInteger(n))fail(`${name} length must be a square`);
  return {n,values:Array.from(matrix)};
}

function checkedSize(n){if(!Number.isInteger(n)||n<1||n>LIMIT)fail(`matrix dimension must be 1–${LIMIT}`);}
function matrixFor(real,imag,name){
  const r=unpack(real,`${name} real`), im=unpack(imag,`${name} imaginary`);
  if(r.n!==im.n)fail(`${name} real and imaginary dimensions differ`);
  checkedSize(r.n);
  if(r.values.some(v=>typeof v!=='number'||!Number.isFinite(v))||
     im.values.some(v=>typeof v!=='number'||!Number.isFinite(v)))fail(`${name} entries must be finite`);
  const peak=Math.max(0,...r.values.map(Math.abs),...im.values.map(Math.abs));
  const tol=1e-12*Math.max(1,peak);
  for(let i=0;i<r.n;i++){
    const d=i*r.n+i;
    if(Math.abs(im.values[d])>tol)fail(`${name} diagonal must be real`);
    for(let j=i+1;j<r.n;j++){
      const a=i*r.n+j,b=j*r.n+i;
      if(Math.abs(r.values[a]-r.values[b])>tol||Math.abs(im.values[a]+im.values[b])>tol)
        fail(`${name} must be Hermitian`);
    }
  }
  return {n:r.n,re:r.values,im:im.values};
}

function solve(real,imag,name,solver=diagonalize){
  const source=matrixFor(real,imag,name),matrix=square(source.n);
  if(typeof solver!=='function')fail('solver must be a function');
  const peak=Math.max(0,...source.re.map(Math.abs),...source.im.map(Math.abs))||1;
  matrix.re.set(source.re.map(value=>value/peak));matrix.im.set(source.im.map(value=>value/peak));
  let result;
  try{result=solver(matrix,true);}catch(error){
    fail(`Hermitian Jacobi solver did not converge: ${error?.message??error}`);
  }
  if(result.values.length!==source.n||!Array.from(result.values).every(Number.isFinite)||
      !Array.isArray(result.eigen)||result.eigen.length!==source.n)fail('invalid eigensystem');
  const n=source.n,raw=result.eigen;
  // A completed Jacobi sweep is not sufficient evidence by itself. Check the
  // original scaled problem and orthogonality so a stagnated solve is rejected.
  for(let k=0;k<n;k++){
    const vector=raw[k];let residual=0;
    for(let i=0;i<n;i++){
      let rr=0,ri=0;
      for(let j=0;j<n;j++){
        const a=i*n+j,vr=vector[2*j],vi=vector[2*j+1];
        const ar=source.re[a]/peak,ai=source.im[a]/peak;
        rr+=ar*vr-ai*vi;
        ri+=ar*vi+ai*vr;
      }
      rr-=result.values[k]*vector[2*i];ri-=result.values[k]*vector[2*i+1];
      residual+=rr*rr+ri*ri;
    }
    if(!Number.isFinite(residual)||Math.sqrt(residual)>2e-10*Math.sqrt(n))
      fail('Hermitian Jacobi solver did not converge (residual check)');
  }
  for(let i=0;i<n;i++)for(let j=0;j<=i;j++){
    let rr=0,ri=0;
    for(let k=0;k<n;k++){
      rr+=raw[i][2*k]*raw[j][2*k]+raw[i][2*k+1]*raw[j][2*k+1];
      ri+=raw[i][2*k]*raw[j][2*k+1]-raw[i][2*k+1]*raw[j][2*k];
    }
    if(Math.abs(rr-(i===j?1:0))>2e-10||Math.abs(ri)>2e-10)
      fail('Hermitian Jacobi solver did not converge (orthogonality check)');
  }
  const values=Array.from(result.values,value=>value*peak);
  if(!values.every(Number.isFinite))fail('eigenvalues exceed finite range');
  return {source,values,raw};
}

/** Return ascending eigenvalues and real eigenvectors (one vector per row).
 * An optional solver override is intended for convergence-failure testing.
 */
export function symmetricEigen(A,{solver=diagonalize}={}){
  const n=unpack(A,'matrix').n;checkedSize(n);
  const {source,values,raw}=solve(A,new Array(n*n).fill(0),'matrix',solver);
  const vectors=raw.map(vector=>Array.from({length:source.n},(_,i)=>vector[2*i]));
  return {values,vectors};
}

/** Return ascending eigenvalues and complex Hermitian eigenvectors.
 * An optional solver override is intended for convergence-failure testing.
 */
export function hermitianEigen(real,imag,{solver=diagonalize}={}){
  const {source,values,raw}=solve(real,imag,'matrix',solver);
  const vectors=raw.map(vector=>({
    real:Array.from({length:source.n},(_,i)=>vector[2*i]),
    imag:Array.from({length:source.n},(_,i)=>vector[2*i+1])
  }));
  return {values,vectors};
}
