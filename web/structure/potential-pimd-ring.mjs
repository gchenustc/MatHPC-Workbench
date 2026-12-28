// Distinguishable nuclei, standard masses. Real orthonormal transform of the
// bead positions. Sample the sum Hamiltonian at k_B P T (no mass scaling).
// PILE-L normal modes: Ceriotti et al., https://arxiv.org/abs/1009.1045
// BCOCB splitting: Korol et al., https://arxiv.org/abs/1911.00931 §II.
import {ACCEL,KB,randomState,randomStream} from './potential-ensemble-bath.mjs';
import {fail} from './potential-study.mjs';

export const HBAR=.6582119569509067; // eV fs
const list=(n,fn)=>Array.from({length:n},(_,i)=>fn(i));
const rows=(P,n)=>list(P,()=>new Float64Array(n));

export function normalModes(P,T){
  const C=list(P,k=>Float64Array.from(list(P,j=>{
    if(!k)return 1/Math.sqrt(P);
    if(2*k===P)return (j%2?-1:1)/Math.sqrt(P);
    const phase=2*Math.PI*j*Math.min(k,P-k)/P;
    return Math.sqrt(2/P)*(2*k<P?Math.cos(phase):Math.sin(phase));
  })));
  return {C,CT:list(P,j=>Float64Array.from(C,row=>row[j])),
    omega:list(P,k=>2*P*KB*T/HBAR*Math.sin(Math.PI*Math.min(k,P-k)/P))};
}

function transform(C,from,to){
  for(let k=0;k<C.length;k++){
    const dest=to[k];
    dest.fill(0);
    for(let j=0;j<C.length;j++){
      const scale=C[k][j],src=from[j];
      for(let d=0;d<src.length;d++)dest[d]+=scale*src[d];
    }
  }
}

export function polymer(f,mass,{beads:P,temperature:T,dt,tauFs,seed}){
  const {C,CT,omega}=normalModes(P,T),rng=randomStream(randomState(seed));
  const n=mass.length,D=3*n,kT=KB*T,sqrtP=Math.sqrt(P),h=.5*dt;
  const q=rows(P,D),v=rows(P,D),x=rows(P,D),F=rows(P,D),modeForce=rows(P,D);
  const scale=Float64Array.from(list(D,d=>ACCEL/mass[Math.floor(d/3)]));
  const sd=Float64Array.from(scale,r=>Math.sqrt(P*kT*r));
  const coeff=omega.map((w,k)=>{
    const damping=dt*(k?2*w:1/tauFs);
    return {r:1/Math.hypot(1,h*w),hw2:h*w*w,drag:Math.exp(-damping),noise:Math.sqrt(-Math.expm1(-2*damping))};
  });
  // A collapsed initial ring preserves the exact input. Its transient is
  // excluded via equilibration. Thermalize all modes, including translations.
  for(let d=0;d<D;d++){
    q[0][d]=sqrtP*f.atoms[Math.floor(d/3)].position[d%3];
    for(let k=0;k<P;k++)v[k][d]=sd[d]*rng.normal();
  }
  function kick(){
    transform(C,F,modeForce);
    for(let k=0;k<P;k++)for(let d=0;d<D;d++)v[k][d]+=h*scale[d]*modeForce[k][d];
  }
  function advance(){
    kick();
    for(let k=0;k<P;k++){
      const {r,hw2,drag,noise}=coeff[k],pos=q[k],vel=v[k];
      for(let d=0;d<D;d++){
        // Each C is the principal square root of cay(dt A_free).
        const a=r*(pos[d]+h*vel[d]),b=r*(vel[d]-hw2*pos[d]);
        const c=drag*b+noise*sd[d]*rng.normal();
        pos[d]=r*(a+h*c);
        vel[d]=r*(c-hw2*a);
        if(!(Math.abs(pos[d])<1e11&&Math.abs(vel[d])<1e6))
          fail('环聚合物积分失稳，请减小步长。','Unstable ring polymer. Reduce the integration step.');
      }
    }
    transform(CT,q,x);
    // F will be replaced with forces on these beads before the closing kick.
  }
  function frame(j){
    const a=j===undefined?q[0]:x[j],b=j===undefined?1/sqrtP:1;
    return {...f,atoms:f.atoms.map((atom,i)=>({...atom,position:[a[3*i]*b,a[3*i+1]*b,a[3*i+2]*b]}))};
  }
  function setForce(j,forces){
    for(let i=0;i<n;i++)F[j].set(forces[i],3*i);
  }
  // Estimators on the identical unwrapped ring. The spring term uses Q_k
  // directly, avoiding minimum-image discontinuities at a cell boundary.
  // See https://arxiv.org/abs/1701.03392, kinetic-energy estimators.
  const radius2=new Float64Array(n),Ksite=new Float64Array(n);
  function estimate(){
    radius2.fill(0);
    Ksite.fill(1.5*kT);
    let spring=0;
    for(let j=0;j<P;j++){
      for(let d=0;d<D;d++){
        const dx=x[j][d]-q[0][d]/sqrtP,i=Math.floor(d/3);
        radius2[i]+=dx*dx/P;
        Ksite[i]-=dx*F[j][d]/(2*P);
        if(j)spring+=(omega[j]*q[j][d])**2/scale[d];
      }
    }
    const Kcv=Ksite.reduce((a,b)=>a+b,0),Kpr=1.5*n*P*kT-spring/(2*P);
    const Rg=Math.sqrt(radius2.reduce((a,b)=>a+b,0)/n);
    return {Kcv,Kpr,Rg,radius2,Ksite};
  }
  for(let j=0;j<P;j++)for(let i=0;i<n;i++)x[j].set(f.atoms[i].position,3*i);
  return {advance,kick,frame,setForce,estimate,x,F};
}
