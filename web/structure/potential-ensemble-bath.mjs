// Cartesian velocities in Å/fs, masses in u and energies in eV.
import {fail} from './potential-study.mjs';

export const KB=8.617333262145e-5, ACCEL=.009648533212331001;

// xoshiro128** and a polar pair of normal variates. The unused variate is
// part of the checkpoint, including at an odd number of Gaussian draws.
export function randomState(seed){
  const word=()=>{
    seed=(seed+0x9e3779b9)>>>0;
    let x=Math.imul(seed^(seed>>>16),0x21f0aaad);
    x=Math.imul(x^(x>>>15),0x735a2d97);
    return (x^(x>>>15))>>>0;
  };
  return {words:[word(),word(),word(),word()],spare:null};
}

export function randomStream(state){
  const q=state.words;
  function uniform(){
    const p=Math.imul(q[1],5),r=Math.imul(p<<7|p>>>25,9)>>>0,t=q[1]<<9;
    q[2]=(q[2]^q[0])>>>0;q[3]=(q[3]^q[1])>>>0;
    q[1]=(q[1]^q[2])>>>0;q[0]=(q[0]^q[3])>>>0;
    q[2]=(q[2]^t)>>>0;q[3]=(q[3]<<11|q[3]>>>21)>>>0;
    return (r+.5)/4294967296;
  }
  function normal(){
    if(state.spare!==null){
      const z=state.spare;
      state.spare=null;
      return z;
    }
    const r=Math.sqrt(-2*Math.log(uniform())),theta=2*Math.PI*uniform();
    state.spare=r*Math.sin(theta);
    return r*Math.cos(theta);
  }
  return {normal,uniform};
}

export function kinetic(v,mass){
  let sum=0;
  for(let i=0;i<v.length;i++){
    const [x,y,z]=v[i];
    sum+=mass[i]*(x*x+y*y+z*z);
  }
  return sum/(2*ACCEL);
}

export function centerVelocity(v,mass){
  const p=[0,0,0];
  let m=0;
  for(let i=0;i<v.length;i++){
    m+=mass[i];
    for(let k=0;k<3;k++)p[k]+=mass[i]*v[i][k];
  }
  return p.map(x=>x/m);
}

// The Maxwell distribution conditioned on zero total momentum. Do not fix
// the kinetic energy to its mean: the first sample must fluctuate as well.
export function thermalNoise(mass,kT,rng){
  const v=mass.map(m=>{
    const sd=Math.sqrt(ACCEL*kT/m);
    return [sd*rng.normal(),sd*rng.normal(),sd*rng.normal()];
  });
  const drift=centerVelocity(v,mass);
  return v.map(row=>row.map((x,k)=>x-drift[k]));
}

export function scale(v,factor){
  return v.map(row=>row.map(x=>x*factor));
}

// Bussi, Donadio & Parrinello, JCP 126, 014101 (2007), App. A.
// A radial OU update with g-1 transverse normals, evaluated as a sum
// of squares to avoid subtractive cancellation at tiny kinetic energy.
function csvr(v,mass,kT,decay,rng){
  const k=kinetic(v,mass);
  if(!k)return thermalNoise(mass,kT*-Math.expm1(-decay),rng);
  const sd=Math.sqrt(-Math.expm1(-decay)*kT/(2*k));
  const radial=Math.exp(-decay/2)+sd*rng.normal();
  let transverse=0;
  for(let j=1;j<3*(mass.length-1);j++)transverse+=rng.normal()**2;
  const magnitude=Math.hypot(radial,sd*Math.sqrt(transverse));
  return scale(v,radial<0?-magnitude:magnitude);
}

export function chainState(s,dof,rng){
  const xi=[],eta=[],inertia=[];
  for(let j=0;j<s.chainLength;j++){
    const q=(j?1:dof)*KB*s.temperature*s.tauFs**2;
    inertia.push(q);
    xi.push(rng.normal()*Math.sqrt(KB*s.temperature/q));
    eta.push(0);
  }
  return {xi,eta,inertia};
}

export function bathEnergy(chain,dof,kT){
  const {xi,eta,inertia}=chain;
  return xi.reduce((sum,x,j)=>sum+.5*inertia[j]*x*x+(j?1:dof)*kT*eta[j],0);
}

// Nosé–Hoover chain. Symmetric sweeps of the chain momenta around a
// simultaneous drift of eta and exponential scaling of atomic velocities.
// Each link integrates dxi/dt=drive-xi_next*xi with its neighbours fixed.
function propagateChain(v,mass,s,chain){
  const {xi,eta,inertia}=chain,g=3*(mass.length-1),kT=KB*s.temperature;
  const h=s.dt/s.subcycles;
  let k=kinetic(v,mass),factor=1;
  function link(j){
    const z=-(xi[j+1]??0)*h/2;
    const drive=(j?inertia[j-1]*xi[j-1]**2-kT:2*k-g*kT)/inertia[j];
    xi[j]=xi[j]*Math.exp(z)+drive*(h/2)*(z===0?1:Math.expm1(z)/z);
  }
  for(let sub=0;sub<s.subcycles;sub++){
    for(let j=xi.length-1;j>=0;j--)link(j);
    const f=Math.exp(-xi[0]*h);
    factor*=f;
    k*=f*f;
    for(let j=0;j<xi.length;j++)eta[j]+=xi[j]*h;
    for(let j=0;j<xi.length;j++)link(j);
    if(!Number.isFinite(factor)||!xi.every(Number.isFinite)||Math.abs(xi[0]*h)>2)
      fail('热浴链失稳，请减小时间步或增大控温时间。','Unstable thermostat chain. Reduce dt or increase the thermostat time.');
  }
  return scale(v,factor);
}

// The central O flow in BAOAB. Positive heat is energy delivered to atoms.
export function thermostat(v,mass,s,state,rng){
  const kT=KB*s.temperature,t=s.dt/s.tauFs;
  let next;
  if(s.thermostat==='nhc')next=propagateChain(v,mass,s,state.chain);
  else if(s.thermostat==='csvr')next=csvr(v,mass,kT,t,rng);
  else{
    const noise=thermalNoise(mass,-kT*Math.expm1(-2*t),rng),c=Math.exp(-t);
    next=v.map((row,i)=>row.map((x,k)=>c*x+noise[i][k]));
  }
  state.heat+=kinetic(next,mass)-kinetic(v,mass);
  return next;
}
