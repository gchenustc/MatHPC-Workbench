// Cell rows are direct lattice vectors. Matrices multiplying column vectors
// below use h=cell^T. Internal pressure is positive in compression (GPa).
import {pressureFactor as GPa} from './energy-calculator.mjs';
import {add,cross,dot,norm,sub} from './periodic-distance.mjs';
import {fail} from './potential-study.mjs';
import {ACCEL,KB,kinetic} from './potential-ensemble-bath.mjs';

const axes=[0,1,2],mat=fn=>axes.map(i=>axes.map(j=>fn(i,j)));
const identity=(i,j)=>i===j?1:0;
const unit=a=>a.map(x=>x/norm(a));
const trans=m=>mat((i,j)=>m[j][i]);
const apply=(m,v)=>m.map(row=>dot(row,v));
const mul=(a,b)=>trans(trans(b).map(v=>apply(a,v)));
const det=([x,y,z])=>dot(x,cross(y,z));
function inverse(a){
  const d=det(a);
  return trans(axes.map(i=>cross(a[(i+1)%3],a[(i+2)%3]).map(x=>x/d)));
}
export const trace=m=>m[0][0]+m[1][1]+m[2][2];
export const voigt=m=>m?[m[0][0],m[1][1],m[2][2],m[1][2],m[0][2],m[0][1]]:Array(6).fill(null);

export function pressureTensor(r,v,mass){
  if(!r.stress)return null;
  return mat((i,j)=>{
    let sum=0;
    for(let a=0;a<mass.length;a++)sum+=mass[a]*v[a][i]*v[a][j];
    return GPa*(sum/(ACCEL*r.volume)-r.stress[i][j]);
  });
}

export function cellMetrics(cell){
  const [a,b,c]=cell,l=cell.map(norm);
  const angles=[ [b,c],[a,c],[a,b] ].map(([u,v])=>
    Math.atan2(norm(cross(u,v)),dot(u,v))*180/Math.PI);
  return [...l,l[1]/l[0],l[2]/l[0],...angles,norm(cross(a,b)),Math.abs(dot(c,unit(cross(a,b))))];
}

export function strain(cell,reference){
  const F=mul(trans(cell),inverse(trans(reference)));
  const C=mul(trans(F),F);
  return mat((i,j)=>(C[i][j]-identity(i,j))/2);
}

// Del Tatto et al., Appl. Sci. 12, 1139 (2022), and arXiv:2111.06402
// eqs. 2.19–20. Scalar pressure times V plus work conjugate to Green
// strain. Positive input sigma is tension in the reference laboratory axes.
// The applied Cauchy tensor varies as the solid deforms.
export function loading(r,s,reference){
  const hydro=s.referencePressureGPa??s.pressureGPa;
  if(s.barostat!=='stress')
    return {work:hydro*r.volume/GPa,pressure:mat((i,j)=>identity(i,j)*hydro)};
  const {sigmaXX:x,sigmaYY:y,sigmaZZ:z,sigmaYZ:u,sigmaXZ:v,sigmaXY:w}=s;
  const stress=[[x+hydro,w,v],[w,y+hydro,u],[v,u,z+hydro]];
  const cell=r.frame.cell,V0=Math.abs(det(reference));
  const F=mul(trans(cell),inverse(trans(reference)));
  const pushed=mul(mul(F,stress),trans(F));
  const strainWork=-V0*(trace(pushed)-trace(stress))/(2*GPa);
  return {work:hydro*r.volume/GPa+strainWork,
    pressure:mat((i,j)=>identity(i,j)*hydro-pushed[i][j]*V0/r.volume)};
}

function transform(f,M){
  const {origin}=f;
  return {...f,cell:f.cell.map(row=>apply(M,row)),atoms:f.atoms.map(a=>({
    ...a,position:add(origin,apply(M,sub(a.position,origin)))
  }))};
}

function guard(increment){
  if(!Number.isFinite(increment)||Math.abs(increment)>.2)
    fail('单次晶胞变化过大。请检查压力、压缩率、调压间隔和时间步。',
      'Excessive cell change. Check pressure, compressibility, barostat interval and dt.');
}

// Bernetti & Bussi, JCP 153, 114107 (2020), eqs. 5 and 9. Physical
// momenta do not rescale. The COM is fixed in reduced coordinates, so
// the ideal term uses g/3=N-1. The observed pressure uses real velocities.
function driving(r,s,reference){
  const {work,pressure}=loading(r,s,reference);
  const thermal=KB*s.temperature*GPa/r.volume;
  const force=mat((i,j)=>-GPa*r.stress[i][j]-pressure[i][j]+identity(i,j)*s.dof/3*thermal);
  return {force,thermal,work};
}

function logGaussian(step,mean,variance){
  const z=step-mean;
  return -.5*(Math.log(variance)+z*z/variance);
}

// Metropolis correction to the finite SCR step. The proposals are Gaussian
// in log(V) or log(A),log(L). The dV or dA dL Jacobian contributes +log(V'/V),
// even with one axis locked. The variance depends on the current volume.
function restricted(r,s,state,rng,rate){
  const {barostat}=s,iso=barostat==='scr';
  const [a,b]=r.frame.cell,n=unit(cross(a,b));
  function parameters(x){
    const {force,thermal}=driving(x,s,state.reference);
    const axial=dot(n,apply(force,n));
    if(iso)return [[rate*trace(force)/3,2*rate*thermal]];
    const plane=[rate*(trace(force)-axial)/3,4*rate*thermal/3];
    const normal=[rate*axial/3,2*rate*thermal/3];
    return barostat==='plane'?[plane]:barostat==='normal'?[normal]:[plane,normal];
  }
  const p=parameters(r),delta=p.map(([mean,variance])=>mean+Math.sqrt(variance)*rng.normal());
  delta.forEach(guard);
  const u=iso?Math.exp(delta[0]/3):barostat==='normal'?1:Math.exp(delta[0]/2);
  const v=iso?u:barostat==='plane'?1:Math.exp(delta.at(-1));
  const M=mat((i,j)=>u*identity(i,j)+(v-u)*n[i]*n[j]);
  const frame=transform(r.frame,M);
  // Avoid accumulating roundoff on the locked vectors of rotated cells.
  frame.cell=r.frame.cell.map((row,i)=>row.map(x=>x*(i===2?v:u)));
  return {frame,logRatio:trial=>{
    const q=parameters(trial);
    return delta.reduce((sum,d,i)=>sum+d+logGaussian(-d,...q[i])-logGaussian(d,...p[i]),0);
  }};
}

// Full 9-component Euler SCR (arXiv:2111.06402, eq. 2.27). No triangular
// projection or frozen rotations. A material basis gives identical noise
// upon globally rotating the cell. It is orthonormal, so the Gaussian
// density remains isotropic in the 9 Cartesian matrix entries.
function flexible(r,s,state,rng,rate){
  function parameters(x){
    const {force,thermal}=driving(x,s,state.reference);
    return {
      mean:mat((i,j)=>rate*(force[i][j]+identity(i,j)*thermal)/3),
      variance:2*rate*thermal/3
    };
  }
  const p=parameters(r),[a,b]=r.frame.cell,e=unit(a),n=unit(cross(a,b)),basis=[e,cross(n,e),n];
  const noise=mul(mul(trans(basis),mat(()=>rng.normal())),basis);
  const M=mat((i,j)=>identity(i,j)+p.mean[i][j]+noise[i][j]*Math.sqrt(p.variance));
  M.forEach((row,i)=>row.forEach((x,j)=>guard(x-identity(i,j))));
  if(det(M)<=0)return null;
  function density(matrix,{mean,variance}){
    let sum=0;
    for(const i of axes)for(const j of axes)
      sum+=logGaussian(matrix[i][j]-identity(i,j),mean[i][j],variance);
    return sum;
  }
  // Target d^9h/V² times the reduced-coordinate factor. For h'=M h
  // the proposal density in h' also contains 1/V³. Reverse uses M^-1.
  return {frame:transform(r.frame,M),logRatio:trial=>
    density(inverse(M),parameters(trial))-density(M,p)-5*Math.log(trial.volume/r.volume)};
}

// A constant-width MC proposal is symmetric in V, independent of the
// current cell. Preserve the initial width across arbitrarily many restarts.
function monteCarlo(r,s,state,rng){
  const dv=(2*rng.uniform()-1)*state.initialVolume*s.volumeStep/100;
  if(r.volume+dv<=0)return null;
  const factor=Math.cbrt(1+dv/r.volume);
  return {frame:transform(r.frame,mat((i,j)=>identity(i,j)*factor)),logRatio:()=>0};
}

export async function barostat(r,s,state,rng,predict){
  const rate=s.dt*s.barostatInterval*s.compressibility/s.tauPFs;
  const generate=s.barostat==='mc'?monteCarlo:['flex','stress'].includes(s.barostat)?flexible:restricted;
  const proposal=generate(r,s,state,rng,rate);
  state.trials++;
  if(!proposal)return {result:r,move:-1,logAcceptance:null};
  const trial=await predict(proposal.frame);
  const deltaWork=loading(trial,s,state.reference).work-loading(r,s,state.reference).work;
  const logAcceptance=s.dof/3*Math.log(trial.volume/r.volume)
    -(trial.energy-r.energy+deltaWork)/(KB*s.temperature)+proposal.logRatio(trial);
  if(!Number.isFinite(logAcceptance))fail('调压接受率无效，请核对晶胞和温压。','Invalid barostat acceptance ratio. Check cell, temperature and pressure.');
  const accepted=Math.log(rng.uniform())<logAcceptance;
  if(accepted)state.accepted++;
  return {result:accepted?trial:r,move:accepted?1:-1,logAcceptance};
}

const phi=z=>z===0?1:Math.expm1(z)/z;
// Isotropic MTK, arXiv:2603.24061 App. B, B1–B9, with both thermostat
// chains absent. Split exact frozen-force velocity, streaming and piston
// flows symmetrically. eta=d log(length)/dt, W in eV fs².
export async function pistonStep(r,v,mass,s,state,predict){
  const W=s.pistonMass,h=s.dt/2,mtk=1+3/s.dof;
  function piston(x,u){
    const force=3*x.volume*(x.pressure-s.pressureGPa)/GPa+2*kinetic(u,mass)*mtk;
    state.eta+=h*force/W;
    guard(3*s.dt*state.eta);
  }
  function kick(x,u){
    const z=-mtk*state.eta*h,c=Math.exp(z),b=ACCEL*h*phi(z);
    return u.map((row,i)=>row.map((y,j)=>c*y+b*x.forces[i][j]/mass[i]));
  }
  piston(r,v);
  const mid=kick(r,v);
  const z=s.dt*state.eta,c=Math.exp(z),b=s.dt*phi(z);
  const f=r.frame;
  const atoms=f.atoms.map((a,i)=>({...a,position:a.position.map((x,j)=>
    f.origin[j]+c*(x-f.origin[j])+b*mid[i][j])}));
  const result=await predict({...f,atoms,cell:f.cell.map(row=>row.map(x=>x*c))});
  const velocities=kick(result,mid);
  piston(result,velocities);
  return {result,velocities};
}
