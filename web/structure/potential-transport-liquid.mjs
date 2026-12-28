// Green–Kubo shear viscosity in Pa s. Require physical fixed-cell NVE time
// and the full instantaneous pressure (kinetic + configurational).
import {avg,budget,check,controls,e,ensure,field,frameFields,fromHistory,history,int,kb,opt,spec,times} from './potential-transport-common.mjs';
import {kinetic,centerVelocity} from './potential-ensemble-bath.mjs';
import {pressureTensor,voigt} from './potential-ensemble-cell.mjs';
import {masses} from './potential-ensemble-settings.mjs';
import {coordinateTransform} from './geometry-edit.mjs';
import {norm,sub} from './periodic-distance.mjs';
import {integrateCorrelation,plateau} from './potential-transport-current.mjs';

const specVisc=spec('液体黏度与结构弛豫','Liquid viscosity and relaxation',
  '需定胞 NVE 生产段，每帧含全应力与速度。三项剪压积分需在 1/e 自散射弛豫后有平台。分层按时间原点位置，扩散以 MSD 曲线显示。请检查液态、相关窗和独立种子。',
  'Use fixed-cell NVE production data with stress and velocities. All three shear integrals must plateau after 1/e self-scattering relaxation. Layer MSD uses origin positions. Check liquid state, windows and seeds.',
  [field('waveQ','散射模长 (1/Å)','Scattering magnitude (1/Å)',2.7,.001,50),
    int('lags','最大延迟（帧，0 自动）','Max lag (frames, 0 auto)',0,0,4096),
    int('blocks','时间分块','Time blocks',5,3,20),
    int('layers','分层数','Layers',4,1,32,{more:true}),
    opt('axis','分层晶轴','Fractional direction',[['c','c','c'],['a','a','a'],['b','b','b']],{more:true}),
    int('discard','丢弃生产帧数','Production frames skipped',0,0,30000,{more:true}),...frameFields]);
export const catalogue={shearViscosity:specVisc};
export function settings(v,extra){
  const s=history(v,controls(specVisc,v),extra.packet,true),{rows}=s.payload;
  const initial=extra.packet.settings;
  ensure((initial.mode==='ensembleRun'?initial.ensemble:initial.mode)==='nve'&&initial.integrator!=='rattle'&&rows.every(r=>r.stress&&r.volume&&r.frame.atoms.length>1&&r.frame.atoms.every(a=>a.velocity)),
    '请提供 NVE 生产段，每帧须有速度和应力。','NVE production frames with velocities and stress required.');
  s.lags||=Math.min(512,Math.max(1,Math.floor(rows.length/(s.blocks*3))));
  ensure(s.lags<rows.length,'请缩短延迟区间。','Shorten the lag range.');
  budget(rows.length*s.lags*rows[0].frame.atoms.length<15000000&&s.layers*s.lags<45000);
  return s;
}

export function run(s,options){
  const api=fromHistory(s,options),{f,rows}=api,n=rows.length,dt=s.intervalFs;
  const V=rows[0].volume,m=masses(f),b=Math.floor(n/s.blocks);
  const x=coordinateTransform(f.cell,f.origin).toFractional,d='abc'.indexOf(s.axis);
  const trace=api.table('liquid_shear',['frame','time_fs','temperature_K','yz_GPa','xz_GPa','xy_GPa']);
  const layers=[],T=[],energies=[];
  const data=rows.map((r,i)=>{
    const v=r.frame.atoms.map(a=>a.velocity);
    ensure(norm(centerVelocity(v,m))<1e-8,'去除质心平动后再采样。','Resample with zero COM velocity.');
    const k=kinetic(v,m),P=voigt(pressureTensor(r,v,m)).slice(3);
    energies.push(k+r.energy);
    T.push(2*k/(3*(m.length-1)*kb));
    layers.push(r.frame.atoms.map(a=>{
      const q=x(a.position)[d];
      return Math.floor((q-Math.floor(q))*s.layers)%s.layers;
    }));
    trace.push([i,r.timeFs,T[i],...P]);
    return P;
  });
  const mean=avg(T);
  ensure(mean>0,'平均温度需大于零。','Positive mean temperature required.');
  const integrate=v=>integrateCorrelation(v,s.lags,dt,1e-27*V/(e*kb*mean),true);
  const t=integrate(data);
  const blocks=b>=2*s.lags?times(s.blocks,i=>integrate(data.slice(i*b,(i+1)*b))):[];
  const curve=api.table('liquid_correlation',['lag_fs','Fs','yz_GPa2','xz_GPa2','xy_GPa2','yz_Pa_s','xz_Pa_s','xy_Pa_s']);
  const out=api.table('liquid_layers',['lag_fs','layer','observations','msd_A2']);
  let tau=null,previous=1;
  for(let l=0;l<=s.lags;l++){
    check(options);
    const counts=new Int32Array(s.layers),msd=new Float64Array(s.layers);
    let F=0;
    for(let i=l;i<n;i++)for(let a=0;a<m.length;a++){
      const g=layers[i-l][a],dist=norm(sub(rows[i].frame.atoms[a].position,rows[i-l].frame.atoms[a].position)),z=s.waveQ*dist;
      msd[g]+=dist*dist;counts[g]++;
      F+=z?Math.sin(z)/z:1;
    }
    F/=m.length*(n-l);
    const cut=Math.exp(-1);
    if(F<=cut&&tau===null)tau=(l-1+(previous-cut)/(previous-F))*dt;
    previous=F;
    counts.forEach((count,g)=>out.push([l*dt,g+1,count,count?msd[g]/count:null]));
    curve.push([l*dt,F,...t.corr[l],...t.integral[l]]);
  }
  const change=Math.abs(avg(T.slice(0,n>>1))-avg(T.slice(n>>1)))/mean;
  const drift=Math.max(...energies.map(x=>Math.abs(x-energies[0])))/m.length;
  const tail=curve.slice(Math.floor(curve.length*2/3));
  const relax=tau!==null&&tau<tail[0][0]&&tail.every(r=>r[1]<Math.exp(-1));
  const stable=dt<=5&&change<.1&&drift<.01*kb*mean;
  const result=api.table('liquid_plateau',['component','tail_span_Pa_s','block_se_Pa_s','passes','eta_Pa_s']);
  const estimates=[0,1,2].map(k=>{
    const p=blocks.length?plateau(t,blocks,k):null;
    const ok=!!(p?.ok&&stable&&relax&&s.lags>=10);
    result.push([k+1,p?.span??null,p?.err??null,Number(ok),ok?p.mean:null]);
    return ok?p.mean:null;
  });
  const valid=estimates.every(x=>x!==null)&&(Math.max(...estimates)-Math.min(...estimates))<.4*avg(estimates);
  api.table('liquid_summary',['temperature_K','relative_change','max_drift_eV_atom','tau_fs','stable','relaxed','passes','eta_Pa_s'])
    .push([mean,change,drift,tau,Number(stable),Number(relax),Number(valid),valid?avg(estimates):null]);
  return api.finish();
}
