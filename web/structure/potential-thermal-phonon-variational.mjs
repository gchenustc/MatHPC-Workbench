// Finite periodic cell with translations removed. In the fixed harmonic
// basis Q is in sqrt(u) Å and K = ∂²E/∂Q² in eV/(u Å²).
// Fixed-centroid, diagonal SCPH and diagonal variational Gaussian equations.
// See https://arxiv.org/abs/1506.01781 and https://arxiv.org/abs/2103.03973.
import {dot} from './periodic-distance.mjs';
import {fail,rand} from './potential-study.mjs';
import {validateForces} from './potential-phonons.mjs';
import {factor,harmonic,matrix,modeVector} from './potential-thermal-phonon-harmonic.mjs';
import {h,kB,occupancy,zeroPoint,scattering} from './potential-thermal-phonon-scattering.mjs';

const freq=k=>Math.sign(k)*factor*Math.sqrt(Math.abs(k));
const sum=a=>a.reduce((v,x)=>v+x,0);
const sq=x=>x*x;
const mean=a=>sum(a)/a.length;
function stderr(a){
  const m=mean(a);
  return Math.sqrt(sum(a.map(x=>sq(x-m)))/(a.length*(a.length-1)));
}
export function variance(k,T,quantum){
  const f=freq(k);
  return quantum?sq(zeroPoint(f))*(2*occupancy(f,T)+1):kB*T/k;
}
function harmonicFree(k,T,quantum){
  const e=h*freq(k),t=kB*T;
  if(!quantum)return t*Math.log(e/t);
  return e/2+(T?t*Math.log(-Math.expm1(-e/t)):0);
}

function trial(ctx,modes){
  const {s,f,masses,api,warnings}=ctx;
  const active=modes.filter(m=>!m.rigid).map(m=>({
    id:modes.indexOf(m)+1,e:modeVector(m,masses),frequency:m.frequency,
    k:m.frequency*Math.abs(m.frequency)/factor**2
  }));
  const d=active.length;
  const steps=active.map(({e})=>s.modeStep/Math.max(...e.map(Math.abs)));
  async function evaluate(amplitudes){
    const u=new Float64Array(masses.length*3);
    for(const [i,q] of amplitudes){
      const {e}=active[i];
      for(let k=0;k<u.length;k++)u[k]+=e[k]*q;
    }
    const max=Math.max(...u.map(Math.abs));
    if(max>1)fail('高斯抽样位移超过 1 Å，请提高初始频率或降低温度。','Gaussian displacements exceed 1 Å. Increase the starting frequency or reduce temperature.');
    const atoms=f.atoms.map((a,i)=>({...a,position:a.position.map((x,k)=>x+u[3*i+k])}));
    const r=await api.predict({...f,atoms});
    validateForces(r,masses.length);
    for(const w of r.warnings??[])warnings.add(w);
    const force=r.forces.flat();
    return {energy:r.energy,g:active.map(({e})=>-dot(e,force)),max};
  }
  return {d,active,steps,evaluate};
}

// One central derivative of the modal gradient on both sides of the
// partner displacement yields the quartic loop. The same calls also
// yield every cubic coupling involving the target and that partner.
async function derivatives(tr,i,j,plus,minus){
  const {steps,evaluate}=tr,a=steps[i],b=steps[j];
  const {g:pp}=await evaluate([[i,a],[j,b]]);
  const {g:pm}=await evaluate([[i,a],[j,-b]]);
  const {g:mp}=await evaluate([[i,-a],[j,b]]);
  const {g:mm}=await evaluate([[i,-a],[j,-b]]);
  const cubic=pp.map((x,k)=>(x+mm[k]-mp[k]-pm[k])/(4*a*b));
  const quartic=(pp[i]-mp[i]+pm[i]-mm[i]-2*(plus[i]-minus[i]))/(2*a*b*b);
  return {cubic,quartic};
}

export async function modeScattering(ctx){
  const {s,api,warnings}=ctx,{modes,anchor}=await harmonic(ctx);
  const tr=trial(ctx,modes),{d,active,steps,evaluate}=tr;
  const i=active.findIndex(m=>m.id===(s.branch||modes.length));
  if(i<0||active.some(m=>m.frequency<=.01))
    fail('三阶计算要求参考晶胞无虚频，所选支不是平移且所有内部模态高于 0.01 THz。',
      'Cubic scattering requires a non-translation target and all internal frequencies above 0.01 THz.');
  const target=active[i],near=active.some((m,j)=>j!==i&&Math.abs(target.frequency-m.frequency)<.001);
  const calc=scattering(ctx,target.frequency,1,near);
  const {g:p}=await evaluate([[i,steps[i]]]),{g:m}=await evaluate([[i,-steps[i]]]);
  const cubic=matrix(d);
  const t=api.table('quartic_loop',['mode','partner','fc4_eV_u2_A4','variance_u_A2','delta_K_eV_u_A2']);
  let dk=0;
  for(let j=0;j<d;j++){
    const res=await derivatives(tr,i,j,p,m),v=variance(active[j].k,s.temperature,true);
    cubic[j].set(res.cubic);
    const correction=.5*res.quartic*v;
    dk+=correction;
    t.push([target.id,active[j].id,res.quartic,v,correction]);
  }
  let worst=0,peak=0;
  for(let j=0;j<d;j++)for(let k=0;k<d;k++){
    const v=.5*(cubic[j][k]+cubic[k][j]);
    worst=Math.max(worst,Math.abs(cubic[j][k]-cubic[k][j]));
    peak=Math.max(peak,Math.abs(v));
    calc.accumulate([0,0,0],active[j].id,active[k].id,active[j].frequency,active[k].frequency,v*v);
  }
  if(worst>Math.max(1e-7,.02*peak))warnings.add('phonon_cubic_asymmetry');
  calc.finish();
  api.table('quartic_shift',['mode','frequency_THz','one_loop_THz','cubic_asymmetry_eV_u15_A3'])
    .push([target.id,target.frequency,freq(target.k+dk),worst]);
  return anchor;
}

async function quarticMatrix(ctx,tr){
  const {d,active,steps,evaluate}=tr,A=matrix(d);
  const t=ctx.api.table('scph_quartic',['mode_i','mode_j','fc4_eV_u2_A4']);
  for(let i=0;i<d;i++){
    const {g:p}=await evaluate([[i,steps[i]]]),{g:m}=await evaluate([[i,-steps[i]]]);
    for(let j=i;j<d;j++){
      const {quartic}=await derivatives(tr,i,j,p,m);
      A[i][j]=A[j][i]=quartic;
      t.push([active[i].id,active[j].id,quartic]);
    }
  }
  return A;
}

function normal(random){
  return Math.sqrt(-2*Math.log(1-random()))*Math.cos(2*Math.PI*random());
}
// Antithetic samples, with the known harmonic term as a control variate.
// Integration by parts gives ⟨∂²V/∂Qᵢ²⟩ = ⟨Qᵢ ∂V/∂Qᵢ⟩ / σᵢ².
// Each pair, rather than each of its members, is an independent draw.
async function stochastic(tr,s,anchor,K,V,z){
  const {d,active,evaluate}=tr;
  const samples=Array.from({length:d},()=>[]),energy=[],centerGradient=Array(d).fill(0);
  let max=0;
  for(const row of z){
    const q=row.map((x,i)=>x*Math.sqrt(V[i]));
    const a=await evaluate(q.map((x,i)=>[i,x])),b=await evaluate(q.map((x,i)=>[i,-x]));
    max=Math.max(max,a.max,b.max);
    let ref=0;
    for(let i=0;i<d;i++){
      const k=active[i].k;
      const grad=(a.g[i]-b.g[i])/2;
      samples[i].push(k+(grad-k*q[i])*q[i]/V[i]);
      centerGradient[i]+=(a.g[i]+b.g[i])/(2*z.length);
      ref+=.5*k*sq(q[i]);
    }
    energy.push(.5*(a.energy+b.energy)-anchor.energy-ref);
  }
  const free=anchor.energy+mean(energy)+sum(K.map((k,i)=>
    harmonicFree(k,s.temperature,s.statistics==='quantum')+.5*(active[i].k-k)*V[i]));
  return {next:samples.map(mean),errors:samples.map(stderr),free,error:stderr(energy),max,
    gradient:Math.max(...centerGradient.map(Math.abs))};
}

export async function selfConsistent(ctx){
  const {api,s,warnings}=ctx,{modes,anchor}=await harmonic(ctx);
  const tr=trial(ctx,modes),{active,d}=tr;
  const loop=s.approach==='scph',random=rand(s.seed);
  const phi=loop?await quarticMatrix(ctx,tr):null;
  // Use common random numbers across steps; report the pair standard error
  // separately from the residual. It is not an independent validation set.
  const z=loop?null:Array.from({length:s.pairs},()=>active.map(()=>normal(random)));
  const init=sq(s.startTHz/factor),floor=sq(.05/factor);
  let K=active.map(m=>m.k>floor?m.k:init);
  const t=api.table('self_consistency',['iteration','max_relative_residual','max_relative_SE',
    'min_trial_THz','min_target_THz','trial_free_eV','free_SE_eV','max_displacement_A','centroid_gradient_eV_A_sqrt_u']);
  const detail=api.table('auxiliary_history',['iteration','mode','auxiliary_THz','target_THz','variance_u_A2','relative_SE']);
  let converged=false,noisy=false,last;
  for(let step=1;step<=s.iterations;step++){
    ctx.signal?.throwIfAborted();
    const V=K.map(k=>variance(k,s.temperature,s.statistics==='quantum'));
    const result=loop?{next:active.map((m,i)=>m.k+.5*dot(phi[i],V))}:await stochastic(tr,s,anchor,K,V,z);
    const {next,errors,free,error,max,gradient}=result;
    if(next.some(x=>!Number.isFinite(x)||Math.abs(x)>1e8))fail('自洽迭代发散。','Self-consistency diverged.');
    const residual=Math.max(...next.map((k,i)=>Math.abs(k-K[i])/K[i]));
    const uncertainty=errors?Math.max(...errors.map((x,i)=>x/K[i])):null;
    noisy=!!errors&&uncertainty>s.tolerance;
    t.push([step,residual,uncertainty,Math.min(...K.map(freq)),Math.min(...next.map(freq)),
      free??null,error??null,max??null,gradient??null]);
    active.forEach((m,i)=>detail.push([step,m.id,freq(K[i]),freq(next[i]),V[i],errors?errors[i]/K[i]:null]));
    last=result;
    converged=residual<=s.tolerance&&!noisy&&next.every(k=>k>floor);
    if(converged||step===s.iterations)break;
    K=K.map((k,i)=>Math.max(floor,k+s.mixing*(next[i]-k)));
  }
  if(!converged)warnings.add('phonon_not_converged');
  if(noisy)warnings.add('phonon_sampling');
  if(last.gradient>.01)warnings.add('phonon_centroid');
  const out=api.table('auxiliary_modes',['mode','harmonic_THz','trial_THz','converged','auxiliary_THz','temperature_K']);
  active.forEach((m,i)=>out.push([m.id,m.frequency,freq(K[i]),+converged,converged?freq(K[i]):null,s.temperature]));
  return anchor;
}
