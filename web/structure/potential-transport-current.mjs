// Integrate extensive currents in eV Å/fs. Fan et al., arXiv:1805.00277.
// Wigner channels follow Simoncelli et al., arXiv:2112.06897, Eq. 47.
import {A,avg,budget,check,components,controls,det,e,ensure,field,int,kb,mul,opt,se,spec,sum,times,voigt,zero6} from './potential-transport-common.mjs';
import {baseSettings,requireBulk,study} from './potential-study.mjs';
import {calculatorFrame} from './energy-calculator.mjs';

const attest={key:'verified',label:['已核实定义、单位、样品与温度','Definitions, units, sample and T verified'],value:false};
const base=[field('temperature','数据温度 (K)','Data temperature (K)',300,1,10000),attest];
export const catalogue={
  thermalCurrent:{...spec('热流与热导率','Heat current and conductivity',
    '需经验证的多体总热流，不能从总应力推断。导入时域数据，检查积分平台或正负驱动线性。结构单点仅作归档参照。',
    'Import validated extensive many-body heat currents. Global stress is insufficient. Test for plateaus or signed linear response. The single point only documents the reference geometry.',
    [opt('method','方法','Method',[['gk','Green–Kubo','Green–Kubo'],['hnemd','HNEMD','HNEMD']]),
      int('lags','最大积分延迟（帧）','Last correlation lag',40,4,5000,{when:s=>s.method==='gk'}),
      int('blocks','时间分块','Time blocks',5,3,20),...base],'data'),
    dataHelp:['严格表头与空格分隔行。\nt_fs F_invA Jx_eVA_fs Jy_eVA_fs Jz_eVA_fs\n0 0 0.1 0.2 0.3\n时间等间隔、从零起。平衡 F=0。HNEMD 沿 x，至少两对等大反向驱动，每个驱动一段，排除暂态。体积取当前晶胞。',
      'Space-separated with exact header.\nt_fs F_invA Jx_eVA_fs Jy_eVA_fs Jz_eVA_fs\n0 0 0.1 0.2 0.3\nUniform times from zero. Equilibrium F=0. HNEMD along x needs at least two ± pairs, one steady segment per field. Current cell volume.']},
  phononTransport:{...spec('声子 BTE 单模近似与 Wigner','Phonon BTE in RTA and Wigner',
    '导入收敛 q 网格、正频率、群速度与散射率。相干项另需速度算符。这里求单模弛豫近似与相干和，不求三阶力常数。当前结构为相同原胞。',
    'Supply converged q weights, positive frequencies, group velocities and scattering rates. Coherences need velocity operators. Computes single-mode RTA and coherent transport. Third-order force constants are external. Match the present primitive cell.',
    [opt('method','通道','Channels',[['rta','BTE · RTA','BTE · RTA'],['wigner','RTA + Wigner 相干','RTA + Wigner coherences']]),...base],'data'),
    dataHelp:['空格分隔，首行 PHONON_radps_mps。每个 q 按序写 Q 权重（总和 1），接 3N 行 M 角频率 散射率 vx vy vz（rad/ps、1/ps、m/s）。相干另加每对 i<j 的 V i j ReX ReY ReZ ImX ImY ImZ（从 1，m/s）。\nQ 1\nM 5 0.1 2500 0 0',
      'Space-separated. First line PHONON_radps_mps. Each Q weight (sum 1) precedes 3N rows M omega Gamma vx vy vz (rad/ps, 1/ps, m/s). For coherence add V i j ReX ReY ReZ ImX ImY ImZ for every i<j (1-based, m/s).\nQ 1\nM 5 0.1 2500 0 0']}
};
function read(text){
  ensure(typeof text==='string'&&text.length>0&&text.length<=32*1024**2&&new TextEncoder().encode(text).length<=32*1024**2);
  const rows=text.trim().split(/\r?\n/,300002);
  budget(rows.length<300002&&rows.every(x=>x.length<=1024));
  return rows.map(x=>x.trim().split(/\s+/,10));
}
function nums(tokens,n){
  ensure(tokens.length===n&&tokens.every(x=>/^[-+]?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?$/.test(x)&&Math.abs(+x)<1e12));
  return tokens.map(Number);
}
function current(s,lines){
  ensure(lines[0].join(' ')==='t_fs F_invA Jx_eVA_fs Jy_eVA_fs Jz_eVA_fs');
  let dt,group;
  const segments=new Map();
  for(const row of lines.slice(1)){
    const [t,F,...J]=nums(row,5);
    ensure(s.method==='gk'?F===0:F!==0&&Math.abs(F)>=1e-12);
    if(!group||group.F!==F){
      ensure(!segments.has(F)&&t===0);
      segments.set(F,group={F,values:[]});
    }
    const n=group.values.length;
    if(n===1)dt??=t;
    ensure(!n||dt>0&&Math.abs(t-n*dt)<1e-6*dt);
    group.values.push(J);
  }
  ensure(dt>0&&dt<=1e6);
  budget(segments.size<=100);
  const size=Math.min(...[...segments.values()].map(g=>g.values.length));
  ensure(size>=s.blocks*(s.method==='gk'?s.lags*2:4),
    '样本太少，请增加热流数据或缩短积分窗。','Insufficient current data. Supply more samples or shorten the window.');
  if(s.method==='hnemd')ensure(segments.size>=4&&[...segments.keys()].every(F=>segments.has(-F)),
    '至少要两对正负场。','Provide at least two signed field pairs.');
  budget(size*(s.lags??1)<12000000);
  return {...s,intervalFs:dt,payload:[...segments.values()]};
}
function phonons(s,lines,n){
  ensure(lines[0].join(' ')==='PHONON_radps_mps');
  const groups=[];
  const width=3*n,pairs=s.method==='rta'?0:width*(width-1)/2;
  budget(lines.length<=120000);
  let index=1;
  const take=(tag,len)=>{
    const row=lines[index++];
    ensure(row?.[0]===tag);
    return nums(row.slice(1),len);
  };
  while(index<lines.length){
    const [w]=take('Q',1);
    ensure(w>0&&w<=1);
    budget(width+pairs<=lines.length-index);
    const modes=times(width,()=>{
      const [omega,gamma,...v]=take('M',5);
      ensure(omega>1e-12&&gamma>1e-12&&omega<=1e6&&gamma<=1e6);
      return {omega,gamma,v};
    });
    const seen=new Set();
    const operators=times(pairs,()=>{
      const [a,b,...v]=take('V',8);
      const key=(a-1)*width+b;
      ensure(Number.isInteger(a)&&Number.isInteger(b)&&a>=1&&a<b&&b<=width&&!seen.has(key));
      seen.add(key);
      return {i:a-1,j:b-1,re:v.slice(0,3),im:v.slice(3)};
    });
    groups.push({w,modes,operators});
  }
  ensure(Math.abs(sum(groups.map(g=>g.w))-1)<1e-8,'q 权重总和须为 1。','q weights must sum to 1.');
  budget(groups.length*(width+pairs)<=50000);
  return {...s,payload:groups};
}
export function settings(frame,v,extra){
  const f=calculatorFrame(frame);
  requireBulk(f);
  const s={...baseSettings(f,v),...controls(catalogue[v.task],v),volumeA3:Math.abs(det(f.cell))};
  ensure(s.verified,'须先核实专用数据的定义、单位和适用条件。','Verify the required data, units and applicability first.');
  const lines=read(extra.data);
  return v.task==='thermalCurrent'?current(s,lines):phonons(s,lines,f.atoms.length);
}
export function integrateCorrelation(values,lag,step,factor,shear=false){
  const mean=A.map(d=>avg(values.map(v=>v[d])));
  const n=values.length,dim=shear?3:6,centered=values.map(v=>v.map((x,d)=>x-mean[d]));
  const corr=[],integral=[];
  for(let l=0;l<=lag;l++){
    const c=Array(dim).fill(0);
    for(let i=l;i<n;i++){
      const v=centered[i],w=centered[i-l];
      for(let d=0;d<3;d++)c[d]+=v[d]*w[d];
      if(!shear){
        c[3]+=.5*(v[1]*w[2]+v[2]*w[1]);c[4]+=.5*(v[0]*w[2]+v[2]*w[0]);c[5]+=.5*(v[0]*w[1]+v[1]*w[0]);
      }
    }
    corr.push(mul(c,1/(n-l)));
    integral.push(c.map((_,d)=>l?integral[l-1][d]+.5*factor*step*(corr[l][d]+corr[l-1][d]):0));
  }
  return {corr,integral};
}
export function plateau(t,blocks,d){
  const last=t.integral.slice(Math.floor(t.integral.length*2/3)).map(v=>v[d]);
  const mean=avg(last),span=Math.max(...last)-Math.min(...last);
  const errors=blocks.map(block=>avg(block.integral.slice(-last.length).map(v=>v[d])));
  const err=se(errors);
  const ok=mean>0&&span<.2*mean&&err<.25*mean&&Math.abs(avg(errors)-mean)<.35*mean;
  return {mean,err,span,ok};
}
const suffix=components.map(k=>k+'_W_mK');
function gk(api,s){
  const v=s.payload[0].values,n=Math.floor(v.length/s.blocks);
  const factor=e*1e25/(s.volumeA3*kb*s.temperature**2);
  const evaluate=a=>integrateCorrelation(a,s.lags,s.intervalFs,factor);
  const total=evaluate(v),blocks=times(s.blocks,i=>evaluate(v.slice(i*n,(i+1)*n)));
  const out=api.table('heat_correlation',['lag_fs',...components.map(k=>'C_'+k+'_eV2A2_fs2'),...suffix]);
  total.corr.forEach((c,l)=>out.push([l*s.intervalFs,...c,...total.integral[l]]));
  const p=api.table('heat_plateau',['axis','tail_span_W_mK','block_se_W_mK','passes','k_W_mK']);
  A.forEach(d=>{
    const {mean,err,span,ok}=plateau(total,blocks,d);
    p.push([d+1,span,err,Number(ok),ok?mean:null]);
  });
}
function driven(api,s){
  const table=api.table('heat_field',['field_per_A','samples','Jx_eVA_fs','Jy_eVA_fs','Jz_eVA_fs','se_Jx_eVA_fs']);
  const response=api.table('heat_response',['abs_field_per_A','xx_W_mK','yx_W_mK','zx_W_mK','se_xx_W_mK','relative_even']);
  const selected=api.table('heat_linearity',['pairs','relative_span','passes','xx_W_mK']);
  const data=new Map();
  for(const {F,values} of s.payload){
    const m=A.map(d=>avg(values.map(r=>r[d]))),n=Math.floor(values.length/s.blocks);
    const err=se(times(s.blocks,i=>avg(values.slice(i*n,(i+1)*n).map(r=>r[0]))));
    data.set(F,{m,err});
    table.push([F,values.length,...m,err]);
  }
  let valid=true;
  for(const [F,p] of data)if(F>0){
    const q=data.get(-F),factor=e*1e25/(2*F*s.volumeA3*s.temperature);
    const delta=mul(A.map(d=>p.m[d]-q.m[d]),factor),err=factor*Math.hypot(p.err,q.err);
    const even=delta[0]?Math.abs((p.m[0]+q.m[0])*factor/delta[0]):null;
    if(!(delta[0]>0&&err<.25*delta[0]&&even<.2))valid=false;
    response.push([F,...delta,err,even]);
  }
  const k=response.map(r=>r[1]),mean=avg(k),spread=mean>0?(Math.max(...k)-Math.min(...k))/mean:null;
  valid=valid&&spread!==null&&spread<.2;
  selected.push([response.length,spread,Number(valid),valid?mean:null]);
}
function bte(api,s){
  const mode=api.table('phonon_channels',['q','weight','mode_i','mode_j','omega_rad_ps','gamma_per_ps','capacity_eV_K',...suffix]);
  const channel=api.table('phonon_transport',['channel',...suffix]);
  const rta=zero6(),coherent=zero6();
  s.payload.forEach(({w,modes,operators},q)=>{
    const C=modes.map(({omega})=>{
      const x=.00065821195695*omega/(kb*s.temperature);
      return x>700?0:kb*x*x*Math.exp(-x)/Math.expm1(-x)**2;
    });
    const factor=w*e*1e18/s.volumeA3; // eV/K * (m/s)^2 * ps / Å^3
    modes.forEach(({omega,gamma,v},i)=>{
      const term=mul(voigt(v,v),factor*C[i]/gamma);
      term.forEach((k,d)=>rta[d]+=k);
      mode.push([q+1,w,i+1,i+1,omega,gamma,C[i],...term]);
    });
    for(const {i,j,re,im} of operators){
      const a=modes[i],b=modes[j],g=(a.gamma+b.gamma)/2;
      // Both orders in Eq. 47, velocity operator Hermitian.
      const coeff=.5*(a.omega+b.omega)*(C[i]/a.omega+C[j]/b.omega)*g/((a.omega-b.omega)**2+g*g);
      const imag=voigt(im,im),term=mul(voigt(re,re).map((x,d)=>x+imag[d]),factor*coeff);
      term.forEach((k,d)=>coherent[d]+=k);
      mode.push([q+1,w,i+1,j+1,null,null,null,...term]);
    }
  });
  channel.push([1,...rta]);
  if(s.method==='wigner')channel.push([2,...coherent],[3,...rta.map((k,d)=>k+coherent[d])]);
}
export async function run(frame,s,options){
  check(options);
  const {payload,...cfg}=s,api=study(cfg,options);
  const ref=await api.predict(calculatorFrame(frame));
  api.segment([ref],[{step:0}]);
  check(options);
  if(s.mode==='phononTransport')bte(api,s);
  else if(s.method==='gk')gk(api,s);
  else driven(api,s);
  return api.finish();
}
