import {masses} from './potential-ensemble-settings.mjs';
import {ACCEL} from './potential-ensemble-bath.mjs';
import {dot,norm,sub} from './periodic-distance.mjs';
import {KB,GPa,mean,sum,blocks,stderr,scaled} from './potential-finite-t-common.mjs';
import {statePoint,correlation} from './potential-finite-t-thermal.mjs';

const planck=6.62607015e-22/1.602176634e-19; // eV / THz
// Remove the three COM pairs in mass-weighted canonical phase space.
// Equal angular frequencies leave precisely 3N−3 independent oscillators.
export function einstein(n,T,frequency){
  return 3*(n-1)*KB*T*Math.log(planck*frequency/(KB*T));
}
export function spring(f,ref,mass,frequency){
  const k=(2*Math.PI*frequency/1000)**2/ACCEL;
  const d=f.atoms.map((a,i)=>sub(a.position,ref.atoms[i].position));
  return {energy:.5*k*sum(d.map((v,i)=>mass[i]*dot(v,v))),
    forces:d.map((v,i)=>v.map(x=>-mass[i]*k*x)),drift:Math.max(...d.map(norm))};
}
export function quadrature(y){
  const n=y.length-1;
  return {simpson:sum(y.map((x,i)=>x*(i===0||i===n?1:i%2?4:2)))/(3*n),
    trapezoid:sum(y.map((x,i)=>x*(i===0||i===n ? .5 : 1)))/n};
}
function tables(api){
  const windows=api.table('einstein_windows',['frame','phase','direction','lambda','T_K','samples','mean_dU_eV',
    'block_se_eV','max_shift_A','ESS','supported','last_mixed_eV','last_ref_eV']);
  const anchors=api.table('einstein_anchors',['frame','phase','T_K','THz','modes','classical_ref_eV','forward_eV','reverse_eV',
    'quadrature_gap_eV','hysteresis_eV','F_fixed_com_eV','F_eV_atom','uncertainty_eV','supported']);
  return {windows,anchors};
}
async function integrate(ctx,ref,T,phase,out){
  const {api,s,warn}=ctx,mass=masses(ref),n=mass.length,totalMass=sum(mass);
  const F0=einstein(n,T,s.frequency),scans=[];
  let ok=true;
  for(const direction of [1,-1]){
    let base=ref;
    const y=[],se=[];
    for(let i=0;i<s.windows;i++){
      const j=direction===1?i:s.windows-1-i,lambda=j/(s.windows-1);
      const values=[];
      let physical,harmonic,worst=0;
      async function mixed(f){
        physical=await api.predict(f);
        harmonic=spring(f,ref,mass,s.frequency);
        const forces=physical.forces.map((row,a)=>row.map((x,b)=>lambda*x+(1-lambda)*harmonic.forces[a][b]));
        // Enforce the fixed COM in the presence of residual force noise.
        const net=[0,1,2].map(k=>sum(forces.map(row=>row[k])));
        return {energy:lambda*physical.energy+(1-lambda)*harmonic.energy,
          forces:forces.map((row,a)=>row.map((x,k)=>x-net[k]*mass[a]/totalMass))};
      }
      const final=await ctx.sample(base,T,null,p=>{
        worst=Math.max(worst,harmonic.drift);
        if(p.stage===2)values.push(physical.energy-harmonic.energy);
      },{},mixed);
      const frame=api.segment([physical],[{stage:phase,step:s.steps,targetTemperature:T}]);
      const c=correlation(values,s.block);
      y[j]=mean(values);se[j]=stderr(blocks(values,s.block));
      const constant=values.every(x=>Math.abs(x-y[j])<1e-12);
      const valid=(c.ok||constant&&se[j]!==null)&&worst<s.driftLimit;
      if(!valid)ok=false;
      if(worst>=s.driftLimit)warn('finiteSite');
      if(!c.ok&&!constant||se[j]===null)warn('finiteShort');
      out.windows.push([frame,phase,direction,lambda,T,values.length,y[j],se[j],worst,constant?null:c.ess,+valid,
        final.potentialEnergy,harmonic.energy]);
      base=physical.frame;
    }
    const {simpson,trapezoid}=quadrature(y);
    scans.push({integral:simpson,gap:Math.abs(simpson-trapezoid),e:se.includes(null)?null:quadrature(se).simpson});
  }
  const [p,m]=scans,F=F0+(p.integral+m.integral)/2;
  const hysteresis=Math.abs(p.integral-m.integral),gap=Math.max(p.gap,m.gap);
  const uncertainty=p.e===null||m.e===null?null:(p.e+m.e+hysteresis)/2+gap;
  ok=ok&&uncertainty!==null&&hysteresis<=2*(p.e+m.e)+1e-10&&gap<=Math.max(n*.001,p.e+m.e);
  if(!ok)warn('finiteIntegration');
  const frame=api.index-1;
  out.anchors.push([frame,phase,T,s.frequency,3*(n-1),F0,p.integral,m.integral,gap,hysteresis,F,F/n,uncertainty,+ok]);
  return {F,uncertainty,ok,frame};
}
export async function anchor(ctx,f){
  await integrate(ctx,f,ctx.s.temperature,1,tables(ctx.api));
  ctx.warn('finiteCOM');
}
// d(G/T) = H d(1/T) + V/T dP. Integrate a linear interpolant of H(T)
// analytically so any arbitrary per-cell energy offset cancels exactly.
// Absolute error envelopes add rather than assuming independent edges.
export function advance(state,a,b){
  const dt=b.T-a.T,dp=b.P-a.P;
  const u=dt/a.T;
  const logTerm=Math.abs(u)<1e-4?u*u*(.5-u*(2/3-.75*u)):Math.log1p(u)-u/(1+u);
  const right=dt?-logTerm/dt:dp/(2*a.T*GPa);
  const left=dt?-dt/(a.T*b.T)-right:right;
  const inc=left*(dt?a.e:a.v)+right*(dt?b.e:b.v);
  const known=state.error!==null&&[a,b].every(x=>(dt?x.se:x.sv)!=null);
  const error=known?state.error+Math.abs(left)*(dt?a.se:a.sv)+Math.abs(right)*(dt?b.se:b.sv):null;
  return {g:state.g+inc,error,ok:state.ok&&a.ok&&b.ok&&known};
}
export function routes(a,start,tFirst){
  const path=[];
  for(let i=0;i<a.length;i++){
    path.push([]);
    for(let j=0;j<a[i].length;j++){
      if(!i&&!j){path[0].push(start);continue;}
      const p=j&&(!i||tFirst);
      const x=p?i:i-1,y=p?j-1:j;
      path[i].push(advance(path[x][y],a[x][y],a[i][j]));
    }
  }
  return path;
}
export async function phases(ctx,frames){
  const {api,s,warn}=ctx,t=tables(api),n=frames[0].atoms.length;
  const raw=api.table('phase_routes',['frame','phase','T_K','P_GPa','H_eV','volume_A3','se_H_eV','se_volume_A3',
    'T_first_G_eV','P_first_G_eV','closure_eV','uncertainty_eV','supported','max_shift_A']);
  const diff=api.table('phase_difference',['frame','first_phase_frame','T_K','P_GPa','B_minus_A_eV_atom','uncertainty_eV_atom',
    'supported','resolved_sign']);
  const crossing=api.table('phase_brackets',['frame','previous_frame','T_begin_K','P_begin_GPa','T_end_K','P_end_GPa',
    'low_delta_eV_atom','high_delta_eV_atom','both_signs_resolved']);
  const phases=[];
  for(const [k,f] of frames.entries()){
    const a=[];
    for(const T of s.T){
      const row=[];
      for(const P of s.P){
        const state=await statePoint(ctx,f,T,P);
        delete state.E;delete state.V;
        row.push(state);
      }
      a.push(row);
    }
    const r=a[0][0];
    const base=await integrate(ctx,scaled(f,r.v),r.T,k+1,t);
    const start={g:(base.F+r.P*r.v/GPa)/r.T,
      error:base.uncertainty===null||r.sv===null?null:(base.uncertainty+Math.abs(r.P)*r.sv/GPa)/r.T,
      ok:r.ok&&base.ok};
    const x=routes(a,start,true),y=routes(a,start,false);
    phases.push(a.map((row,i)=>row.map((q,j)=>{
      const u=x[i][j],v=y[i][j],{frame,T,P}=q;
      const gap=Math.abs(u.g-v.g)*T;
      const se=u.error===null||v.error===null?null:Math.max(u.error,v.error)*T;
      const ok=u.ok&&v.ok&&se!==null&&gap<=2*se+1e-10;
      if(!ok)warn('finiteIntegration');
      const error=se===null?null:se+gap/2;
      raw.push([frame,k+1,T,P,q.e,q.v,q.se,q.sv,u.g*T,v.g*T,gap,error,+ok,q.worst]);
      return {frame,T,P,g:(u.g+v.g)*T/2,error,ok};
    })));
  }
  const data=[];
  for(const [i,row] of phases[0].entries()){
    data.push([]);
    for(const [j,a] of row.entries()){
      const b=phases[1][i][j],d=(b.g-a.g)/n,ok=a.ok&&b.ok;
      const e=a.error===null||b.error===null?null:(a.error+b.error)/n;
      const sign=ok&&e!==null&&Math.abs(d)>2*e?Math.sign(d):null;
      data[i].push({d,e,sign,...b});
      diff.push([b.frame,a.frame,a.T,a.P,d,e,+ok,sign]);
      for(const prev of [data[i-1]?.[j],data[i][j-1]]){
        if(!prev)continue;
        const interval=d*prev.d<=0||e!==null&&Math.abs(d)<=2*e||prev.e!==null&&Math.abs(prev.d)<=2*prev.e;
        if(interval)crossing.push([b.frame,prev.frame,prev.T,prev.P,a.T,a.P,prev.d,d,+(sign*prev.sign<0)]);
      }
    }
  }
  warn('finiteCOM');warn('finitePhase');
}
