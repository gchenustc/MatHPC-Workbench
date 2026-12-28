import {KB,GPa,mean,sum,variance,stderr,blocks,append,volume,change,scaled,ensureStress} from './potential-finite-t-common.mjs';
import {cellMetrics,voigt} from './potential-ensemble-cell.mjs';
import {atomicWeight} from './atomic-weights.mjs';
import {vibrationThermo} from './potential-thermo.mjs';

// Initial-positive autocorrelation estimate with a bounded lag. A positive
// tail at the cap is unresolved and cannot certify independent blocks.
export function correlation(x,size){
  const m=mean(x),v=variance(x),n=x.length;
  if(!(v>0)||n<8)return {ess:0,ok:false,tau:null};
  let tau=1;
  const lag=Math.min(500,Math.floor(n/4));
  for(let j=1;j<=lag;j++){
    let a=0;
    for(let i=j;i<n;i++)a+=(x[i]-m)*(x[i-j]-m);
    const c=a/(n-j)/v;
    if(c<=0){
      const ess=n/tau;
      return {tau,ess,ok:n>=4*size&&ess>=30&&size>=tau};
    }
    tau+=2*c;
  }
  return {tau:null,ess:0,ok:false};
}
export function estimates(E,V,T,n,size,npt){
  const f=x=>variance(x)/(n*KB*T*T),v=x=>variance(x)/(KB*T*mean(x)*GPa);
  const ce=correlation(E,size),cv=correlation(V,size);
  const heat=ce.ok?f(E):null,compress=npt&&cv.ok?v(V):null;
  return {heat,compress,ce,cv,bulk:compress>0?1/compress:null,
    seHeat:ce.ok?stderr(blocks(E,size,f)):null,seCompress:npt&&cv.ok?stderr(blocks(V,size,v)):null};
}
export async function statePoint(ctx,f,T,P){
  const {s,api,warn}=ctx,E=[],V=[],p=[],temps=[],dens=[],total=[],lattice=[],n=f.atoms.length;
  const mass=sum(f.atoms.map(a=>atomicWeight.get(a.element)))*1.66053906660;
  let accepted=0,trials=0,worst=0;
  const v0=volume(f);
  const last=await ctx.sample(f,T,P,sample=>{
    if(sample.stage!==2)return;
    const {totalEnergy,volume,instantPressure,temperature,frame,volumeMove}=sample;
    if(s.mode==='thermalPhase'){
      const l=Math.cbrt(v0/volume);
      frame.atoms.forEach((a,i)=>{
        const d=a.position.map((x,j)=>l*(x-frame.origin[j])+f.origin[j]-f.atoms[i].position[j]);
        worst=Math.max(worst,Math.hypot(...d));
      });
    }
    total.push(totalEnergy);E.push(P==null?totalEnergy:totalEnergy+P*volume/GPa);V.push(volume);
    if(instantPressure!==null)p.push(instantPressure);
    temps.push(temperature);dens.push(mass/volume);
    lattice.push(cellMetrics(frame.cell).slice(0,3));
    if(volumeMove)trials++;
    if(volumeMove===1)accepted++;
  });
  const frame=append(api,[last]);
  const stats=estimates(E,V,T,n,s.block,P!=null);
  // Only complete production blocks contribute to the SE. An accepted
  // move in a discarded tail cannot establish variation between blocks.
  const volumeBlocks=blocks(V,s.block);
  const sampled=accepted>0&&volumeBlocks.some(v=>v!==volumeBlocks[0]);
  const sv=P==null||sampled?stderr(volumeBlocks):null;
  const enough=stats.ce.ok&&(P==null||stats.cv.ok&&accepted>=5);
  const ok=enough&&!(worst>=s.driftLimit);
  if(!enough)warn('finiteShort');
  if(worst>=s.driftLimit)warn('finiteSite');
  return {frame,T,P,ok,n,e:mean(E),se:stderr(blocks(E,s.block)),v:mean(V),sv,
    lengths:[0,1,2].map(i=>mean(lattice.map(q=>q[i]))),pressure:mean(p),density:mean(dens),temp:mean(temps),
    total:mean(total),accepted,trials,stats,E,V,worst};
}
export async function grid(ctx,f){
  const {s,api,warn}=ctx,n=f.atoms.length,npt=s.ensemble==='npt';
  const states=api.table('thermal_states',['frame','T_K','P_GPa','observed_K','internal_GPa','a_A','b_A','c_A','volume_A3',
    'se_volume_A3','density_g_cm3','total_eV','H_eV','se_E_or_H_eV','accepted','attempts','supported']);
  const response=api.table('thermal_response',['frame','T_K','P_GPa','Cv_eV_K_atom','Cp_eV_K_atom','se_C_eV_K_atom',
    'kappa_GPa_inv','se_kappa_GPa_inv','bulk_GPa','harmonic_Cv_eV_K_atom','energy_ESS','volume_ESS','blocks']);
  const slopes=api.table('thermal_slopes',['frame','first_frame','T_mid_K','P_mid_GPa','alphaV_K_inv','Cv_eV_K_atom',
    'Cp_eV_K_atom','kappa_GPa_inv','bulk_GPa','supported']);
  const raw=api.table('thermal_blocks',['frame','block','mean_E_or_H_eV','mean_volume_A3','var_E_or_H_eV2','var_volume_A6']);
  const data=[];
  for(const [i,T] of s.T.entries()){
    data.push([]);
    for(const [j,P] of s.P.entries()){
      const a=await statePoint(ctx,f,T,P),{frame,stats:b}=a;
      data[i].push(a);
      states.push([frame,T,P,a.temp,a.pressure,...a.lengths,a.v,a.sv,a.density,a.total,npt?a.e:null,a.se,
        npt?a.accepted:null,npt?a.trials:null,+a.ok]);
      const h=s.spectrum?vibrationThermo(s.spectrum,T,{cutoffTHz:0}).heatCapacity/n:null;
      response.push([frame,T,P,npt?null:b.heat,npt&&a.ok?b.heat:null,a.ok?b.seHeat:null,
        npt&&a.ok?b.compress:null,npt&&a.ok?b.seCompress:null,npt&&a.ok?b.bulk:null,h,b.ce.ess,
        npt?b.cv.ess:null,Math.floor(a.E.length/s.block)]);
      for(let k=0;k+s.block<=a.E.length;k+=s.block){
        const e=a.E.slice(k,k+s.block),v=a.V.slice(k,k+s.block);
        raw.push([frame,k/s.block+1,mean(e),mean(v),variance(e),variance(v)]);
      }
      for(const prev of [data[i-1]?.[j],data[i][j-1]]){
        if(!prev)continue;
        const dT=T-prev.T,dP=P-prev.P,ln=Math.log(a.v/prev.v);
        const small=!npt||Math.abs(Math.expm1(ln))*100<=s.jump;
        if(!small)warn('finiteJump');
        const ok=small&&a.ok&&prev.ok,C=ok&&dT?(a.e-prev.e)/dT/n:null,k=ok&&dP?-ln/dP:null;
        slopes.push([frame,prev.frame,(T+prev.T)/2,npt?(P+prev.P)/2:null,ok&&dT&&npt?ln/dT:null,
          npt?null:C,npt?C:null,k,k>0?1/k:null,+ok]);
      }
    }
  }
  warn('finiteClassical');
}
const components=[[0,0],[1,1],[2,2],[1,2],[0,2],[0,1]];
export function strained(f,j,e){
  const [a,b]=components[j];
  return change(f,v=>{
    const u=v.slice();
    u[a]+=v[b]*e/2;u[b]+=v[a]*e/2;
    return u;
  });
}
const physicalStress=r=>voigt(ensureStress(r).stress).map(x=>GPa*x);
function cov(x,y){
  const a=mean(x),b=mean(y);
  return mean(x.map((v,i)=>(v-a)*(y[i]-b)));
}
// Fixed fractional coordinates: d<sigma_config>/de =
// <d sigma_config/de> - beta V cov(sigma_config, sigma_config).
// Add the derivative of -(N-1)kT I/V separately. These are Cauchy
// tangents under prestress, not zero-stress free-energy Hessians.
export function fluctuation(virials,affine,i,j,T,V,n){
  const d=mean(affine.map(t=>t[j][i]));
  const c=-V*cov(virials.map(a=>a[i]),virials.map(a=>a[j]))/(KB*T*GPa);
  const k=i<3&&j<3?(n-1)*KB*T*GPa/V:0;
  return [d,c,k,d+c+k];
}
async function stressWindow(ctx,f,T,reference){
  const {s,api}=ctx,observations=[],virials=[],affine=[];
  const last=await ctx.sample(f,T,null,async a=>{
    if(a.stage!==2)return;
    virials.push(physicalStress(a.prediction));
    observations.push(voigt(a.pressureTensor).map(v=>-v));
    if(reference&&(observations.length-1)%s.bornEvery===0){
      const slope=[],e=1e-4;
      for(let j=0;j<6;j++){
        const p=physicalStress(await api.predict(strained(a.prediction.frame,j,e)));
        const m=physicalStress(await api.predict(strained(a.prediction.frame,j,-e)));
        slope.push(p.map((x,i)=>(x-m[i])/(2*e)));
      }
      affine.push(slope);
    }
  });
  const cols=components.map((_,i)=>observations.map(t=>t[i]));
  const errors=cols.map(x=>stderr(blocks(x,s.block)));
  return {frame:append(api,[last]),avg:cols.map(mean),errors,virials,affine};
}
export async function elastic(ctx,f){
  const {s,api,warn}=ctx;
  const raw=api.table('elastic_stress',['frame','T_K','P_GPa','component','engineering_strain',
    ...['xx','yy','zz','yz','xz','xy'].map(k=>k+'_GPa'),...['xx','yy','zz','yz','xz','xy'].map(k=>'se_'+k+'_GPa')]);
  const slope=api.table('elastic_slopes',['frame','T_K','P_GPa','stress_i','strain_j','strain_abs','slope_GPa','se_GPa','even_residual_GPa']);
  const table=api.table('elastic_tangent',['frame','T_K','P_GPa','stress_i','strain_j','prestress_GPa','slope_fit_GPa','max_spread_GPa',
    'affine_GPa','covariance_GPa','kinetic_GPa','fluctuation_tangent_GPa','affine_samples','supported']);
  for(const T of s.T)for(const P of s.P){
    const state=await statePoint(ctx,f,T,P);
    const base=scaled(f,state.v),ref=await stressWindow(ctx,base,T,true);
    raw.push([ref.frame,T,P,0,0,...ref.avg,...ref.errors]);
    for(let j=0;j<6;j++){
      const segments=[];
      for(const e of s.amplitudes){
        const pair=[];
        for(const sign of [-1,1]){
          const x=await stressWindow(ctx,strained(base,j,e*sign),T,false);
          raw.push([x.frame,T,P,j+1,e*sign,...x.avg,...x.errors]);pair.push(x);
        }
        const [lo,hi]=pair;
        segments.push(hi.avg.map((v,i)=>{
          const C=(v-lo.avg[i])/(2*e);
          const error=hi.errors[i]===null?null:Math.hypot(hi.errors[i],lo.errors[i])/(2*e);
          const even=(v+lo.avg[i])/2-ref.avg[i];
          slope.push([hi.frame,T,P,i+1,j+1,e,C,error,even]);
          return C;
        }));
      }
      for(let i=0;i<6;i++){
        const c=segments.map(x=>x[i]),weights=s.amplitudes.map(e=>e*e);
        const fit=sum(c.map((v,k)=>v*weights[k]))/sum(weights),spread=Math.max(...c)-Math.min(...c);
        const ff=fluctuation(ref.virials,ref.affine,i,j,T,volume(base),f.atoms.length);
        const ok=state.ok&&ref.affine.length>=4&&ref.errors[i]!==null&&spread<Math.max(2,Math.abs(fit)*.1);
        if(!ok)warn('finiteShort');
        table.push([ref.frame,T,P,i+1,j+1,ref.avg[i],fit,spread,...ff,ref.affine.length,+ok]);
      }
    }
  }
  warn('finiteElastic');
}
