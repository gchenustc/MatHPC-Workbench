// Lowest-order cubic bubble. ALAMODE theoretical background, Eq. (3):
// https://alamode.readthedocs.io/en/latest/anphondir/formalism_anphon.html
// Frequencies and Lorentzian half width η are cycles/ps. A matrix element
// in eV divided by Planck's h is in THz. The two signs of every pole are
// kept, including the counter-rotating terms, also away from resonance.
import {fail} from './potential-study.mjs';
import {factor} from './potential-thermal-phonon-harmonic.mjs';
import {hMeV} from './potential-thermal-phonon-spectra.mjs';

export const h=hMeV*.001, kB=8.617333262145e-5;
export const occupancy=(f,T)=>T===0?0:1/Math.expm1(h*f/(kB*T));
export const zeroPoint=f=>Math.sqrt(h*factor**2/(2*f));

export function bubble(f,u,v,vertex2,T,eta){
  const m=occupancy(u,T),n=occupancy(v,T);
  const scale=vertex2*(zeroPoint(f)*zeroPoint(u)*zeroPoint(v)/h)**2/2;
  function term(p,b){
    const left=f-p,right=f+p;
    const a=b*scale/(left**2+eta**2),c=b*scale/(right**2+eta**2);
    return [a*left-c*right,eta*(a-c)];
  }
  const [ds,decay]=term(u+v,1+m+n);
  const [cs,collision]=term(u-v,n-m);
  return {shift:ds+cs,decay,collision};
}

export function scattering(ctx,frequency,mesh,nearDegenerate=false){
  const {s,warnings,api}=ctx;
  if(!(frequency>.01))fail('目标模态须高于 0.01 THz。','Use a target mode above 0.01 THz.');
  const t=api.table('three_phonon',['qx','qy','qz','partner_1','partner_2','f1_THz','f2_THz',
    'vertex_sq_eV2_u3_A6','decay_HWHM_THz','collision_HWHM_THz','shift_THz']);
  const widths=[.5,1,2].map(m=>({eta:s.broadening*m,shift:0,decay:0,collision:0}));
  let dropped=0,unstable=false;
  const points=mesh**3;
  function accumulate(q,j,k,u,v,vertex2){
    if(!(u>.01&&v>.01)){
      dropped++;
      unstable||=u<-.001||v<-.001;
      return;
    }
    for(const w of widths){
      const b=bubble(frequency,u,v,vertex2/points,s.temperature,w.eta);
      w.shift+=b.shift;w.decay+=b.decay;w.collision+=b.collision;
      if(w===widths[1])t.push([...q,j,k,u,v,vertex2,b.decay,b.collision,b.shift]);
    }
  }
  function finish(){
    const mid=widths[1],width=mid.decay+mid.collision;
    const spread=Math.max(...widths.map(w=>Math.abs(w.decay+w.collision-width)));
    if(unstable)warnings.add('vibration_imaginary');
    if(dropped)warnings.add('phonon_skipped');
    if(nearDegenerate)warnings.add('phonon_degenerate');
    if(spread>.2*width)warnings.add('phonon_broadening');
    if(width>.1*frequency||Math.abs(mid.shift)>.1*frequency)warnings.add('phonon_broad');
    const summary=api.table('bubble_sensitivity',['mesh','triples','excluded','temperature_K','mode_THz','eta_THz',
      'decay_HWHM_THz','collision_HWHM_THz','FWHM_THz','dynamic_shift_THz','tau_RTA_ps','RTA_relative']);
    for(const w of widths){
      const gamma=w.decay+w.collision;
      // RTA population lifetime = 1/(2 Im Σ), with angular frequencies.
      // Effective frequency references may already include a static shift.
      // Never add the perturbative shift to the supplied branch frequency.
      const resolved=mesh>1&&!unstable&&!nearDegenerate&&gamma>1e-12&&gamma<frequency*.1&&
        Math.abs(w.shift)<frequency*.1&&spread<=.2*width;
      summary.push([mesh,t.length,dropped,s.temperature,frequency,w.eta,w.decay,w.collision,2*gamma,w.shift,
        resolved?1/(4*Math.PI*gamma):null,resolved?width/gamma:null]);
    }
    if(!summary[1][10])warnings.add('phonon_no_tau');
  }
  return {accumulate,finish};
}
