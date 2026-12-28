// Positive-frequency spectra use cycles/ps (THz). Integration is a bin sum
// including each of DC and Nyquist once. Zero padding does not improve resolution.
import {fail} from './potential-study.mjs';
import {dot,norm,cross} from './periodic-distance.mjs';
import {times} from './lattice-geometry.mjs';
import {reciprocal} from './material-kpath.mjs';

export const hMeV=4.135667696923859;
const tau=2*Math.PI;
const array=n=>new Float64Array(n);
export const sum=v=>v.reduce((x,y)=>x+y,0);
const peak=v=>v.reduce((i,y,j)=>y>v[i]?j:i,0);

function fourier(a,b,inv=false){
  const n=a.length;
  for(let i=1,j=0;i<n;i++){
    let h=n>>1;
    while(j&h){j^=h;h>>=1;}
    j|=h;
    if(i<j){
      let v=a[i];a[i]=a[j];a[j]=v;
      v=b[i];b[i]=b[j];b[j]=v;
    }
  }
  for(let m=2;m<=n;m*=2){
    const h=m/2;
    for(let j=0;j<h;j++){
      const angle=(inv?tau:-tau)*j/m,c=Math.cos(angle),s=Math.sin(angle);
      for(let k=j;k<n;k+=m){
        const l=k+h,x=a[l]*c-b[l]*s,y=b[l]*c+a[l]*s;
        a[l]=a[k]-x;b[l]=b[k]-y;a[k]+=x;b[k]+=y;
      }
    }
  }
  if(inv)for(let i=0;i<n;i++){a[i]/=n;b[i]/=n;}
}

export function spectralGrid(n,dt,window){
  const size=2**Math.ceil(Math.log2(n*2-1)),bins=size/2+1;
  const w=Float64Array.from({length:n},(_,i)=>window==='hann'?.5-.5*Math.cos(tau*i/(n-1)):1);
  const scale=dot(w,w),df=1000/(size*dt),resolution=1000/(n*dt);
  const frequency=Array.from({length:bins},(_,i)=>i*df);
  function transform(real,imag){
    const part=v=>{
      const a=array(size);
      if(v){
        const mean=sum(v)/n;
        for(let i=0;i<n;i++)a[i]=(v[i]-mean)*w[i];
      }
      return a;
    };
    const a=part(real),b=part(imag);
    fourier(a,b);
    return {a,b};
  }
  // Re cross spectra. For complex density/current amplitudes, averaging q
  // with -q by folding positive and negative frequency preserves the sum rule.
  function add(out,u,v=u){
    const value=i=>(u.a[i]*v.a[i]+u.b[i]*v.b[i])/(scale*size*df);
    for(let i=0;i<bins;i++)out[i]+=value(i)+(i&&i<size/2?value(size-i):0);
  }
  function correlations(power){
    const a=array(size);
    for(let i=0;i<bins;i++){
      const paired=i&&i<size/2;
      a[i]=power[i]*df*size/(paired?2:1);
      if(paired)a[size-i]=a[i];
    }
    fourier(a,array(size),true);
    return a.subarray(0,n);
  }
  return {n,dt,df,bins,frequency,resolution,transform,add,correlations};
}

export function vdos({api,s,f,rows,masses,grid,signal}){
  const {n,bins,df,frequency,dt}=grid;
  const all=array(bins),selected=array(bins);
  const axes=['x','y','z'].map(()=>array(bins));
  const ids=new Set(s.sites),axis=['x','y','z'].indexOf(s.direction);
  const totalMass=sum(masses);
  const drift=rows.map(r=>[0,1,2].map(k=>s.removeDrift?
    r.frame.atoms.reduce((a,b,i)=>a+b.velocity[k]*masses[i],0)/totalMass:0));
  for(const [i,atom] of f.atoms.entries()){
    signal?.throwIfAborted();
    const active=(!ids.size||ids.has(i+1))&&(!s.element||atom.element===s.element);
    for(let k=0;k<3;k++){
      const spectrum=grid.transform(rows.map((r,j)=>
        (r.frame.atoms[i].velocity[k]-drift[j][k])*Math.sqrt(masses[i])));
      grid.add(all,spectrum);
      if(active){
        grid.add(axes[k],spectrum);
        if(axis<0||axis===k)grid.add(selected,spectrum);
      }
    }
  }
  const c=grid.correlations(all),p=grid.correlations(selected);
  if(!(c[0]>1e-28))fail('去均值后没有速度波动，无法归一化。','No velocity fluctuations remain after mean removal.');
  const a=api.table('vacf',['lag_fs','origins','mass_u_A2_fs2','normalized','projected']);
  for(let i=0;i<n;i++)a.push([i*dt,n-i,c[i],c[i]/c[0],p[i]/c[0]]);
  const t=api.table('vdos',['frequency_THz','total_per_THz','selected_per_THz','x_per_THz','y_per_THz','z_per_THz']);
  frequency.forEach((x,i)=>t.push([x,...[all,selected,...axes].map(y=>y[i]/c[0])]));
  api.table('vdos_sum',['integral','selected_fraction','peak_THz','selected_peak_THz'])
    .push([sum(all)*df/c[0],sum(selected)*df/c[0],frequency[peak(all)],sum(selected)>0?frequency[peak(selected)]:null]);
}

// No phase unwrapping needed for integer supercell reciprocal indices.
export function currents({api,s,f,rows,grid,signal}){
  const {n,bins,frequency}=grid;
  const t=api.table('dynamic_structure',['q_index','h','k','l','Q_A_1','frequency_THz','density_per_THz',
    'longitudinal_A2_fs2_THz','transverse_A2_fs2_THz','cross_per_THz','cross_L_A2_fs2_THz','cross_T_A2_fs2_THz']);
  const basis=reciprocal(f.cell),N=f.atoms.length;
  const pair=s.pairA&&s.pairB;
  for(const [iq,hkl] of s.qPoints.entries()){
    signal?.throwIfAborted();
    const q=times(hkl,basis),length=norm(q);
    const e=q.map(x=>x/length);
    const r=cross(e,Math.abs(e[0])<.8?[1,0,0]:[0,1,0]),t1=r.map(x=>x/norm(r));
    const axes=[null,e,t1,cross(e,t1)],data=()=>[array(bins),array(bins),array(bins)];
    const total=data(),crossData=data();
    for(const [k,direction] of axes.entries()){
      const make=()=>[array(n),array(n)];
      const all=make(),a=pair&&make(),b=pair&&make();
      for(const [j,row] of rows.entries())for(const atom of row.frame.atoms){
        const arg=dot(q,atom.position),value=(direction?dot(direction,atom.velocity):1)/Math.sqrt(N);
        const x=value*Math.cos(arg),y=value*Math.sin(arg);
        all[0][j]+=x;all[1][j]+=y;
        if(pair&&atom.element===s.pairA){a[0][j]+=x;a[1][j]+=y;}
        if(pair&&atom.element===s.pairB){b[0][j]+=x;b[1][j]+=y;}
      }
      const m=Math.min(k,2);
      grid.add(total[m],grid.transform(...all));
      if(pair)grid.add(crossData[m],grid.transform(...a),grid.transform(...b));
    }
    frequency.forEach((x,i)=>t.push([iq+1,...hkl,length,x,...total.map(y=>y[i]),...crossData.map(y=>pair?y[i]:null)]));
  }
}

// Dynasor convention, https://dynasor.materialsmodeling.org/tutorials/dho_peak_fitting.html
// Equation of motion: x'' + Γ x' + ω₀² x = noise. Fitted coordinates are
// f₀=ω₀/2π and g=Γ/2π. τ=2/Γ is the oscillation amplitude decay time.
// Variable projection eliminates amplitude. Refine the best log-spaced
// starting points in log(f₀), log(g) so both quantities remain positive.
export function fitDho(x,y,kind,resolution){
  const i=peak(y),max=y[i],n=x.length;
  if(n<8||!(max>0)||!(resolution>0))return null;
  const scale=x[n-1],z=x.map(v=>v/scale),u=y.map(v=>v/max);
  const y2=dot(u,u),velocity=kind==='velocity';
  const floor=Math.max(resolution/scale/100,1e-8);
  const shape=(v,f,g)=>(velocity?v*v:1)/((f*f-v*v)**2+(v*g)**2);
  function loss(p,fit=false){
    const f=Math.exp(p[0]),g=Math.exp(p[1]);
    if(!(f>=floor&&f<=2&&g>=floor&&g<=10))return {loss:Infinity,p};
    let ab=0,aa=0;
    for(let j=0;j<n;j++){
      const a=shape(z[j],f,g);
      aa+=a*a;ab+=a*u[j];
    }
    const A=ab/aa;
    let err=0;
    for(let j=0;j<n;j++)err+=(u[j]-A*shape(z[j],f,g))**2;
    return {loss:err,p,f:f*scale,g:g*scale,fit:fit?z.map(v=>max*A*shape(v,f,g)):null};
  }
  let best;
  const starts=[Math.max(floor,z[i]),.1,.35,.75];
  for(const f of starts)for(const g of [resolution/scale,.03,.2,1,3]){
    const a=Math.log(f),b=Math.log(g);
    const tri=[[a,b],[a+.17,b],[a,b+.17]].map(p=>loss(p));
    for(let j=0;j<140;j++){
      tri.sort((a,b)=>a.loss-b.loss);
      const [lo,mid,hi]=tri;
      if(!Number.isFinite(lo.loss)||Math.max(...lo.p.map((t,k)=>Math.abs(t-hi.p[k])))<1e-9)break;
      const c=lo.p.map((v,k)=>(v+mid.p[k])/2);
      const trial=t=>loss(c.map((v,k)=>v+t*(v-hi.p[k])));
      const ref=trial(1);
      if(ref.loss<lo.loss){
        const far=trial(2);
        tri[2]=far.loss<ref.loss?far:ref;
      }else if(ref.loss<mid.loss)tri[2]=ref;
      else{
        const near=trial(ref.loss<hi.loss?.5:-.5);
        if(near.loss<Math.min(ref.loss,hi.loss))tri[2]=near;
        else for(let m=1;m<=2;m++)tri[m]=loss(tri[m].p.map((v,k)=>(v+lo.p[k])/2));
      }
    }
    for(const p of tri)if(!best||p.loss<best.loss)best=p;
  }
  if(!Number.isFinite(best?.loss))return null;
  const {f,g,fit}=loss(best.p,true),rel=Math.sqrt(best.loss/y2);
  const overdamped=g>=2*f;
  const unresolved=g<2*resolution||f<3*resolution||f+g>scale||f-g<x[0];
  const overlap=x.some((v,j)=>Math.abs(v-f)>Math.max(g,2*resolution)&&y[j]-fit[j]>.25*max);
  const bad=rel>.25||overlap;
  return {f,g,fit,rel,overdamped,unresolved,bad,overlap,
    lifetime:!overdamped&&!unresolved&&!bad?1/(Math.PI*g):null};
}

export function recordFit(api,warnings,x,y,kind,resolution,reference,blocks=[]){
  const dho=fitDho(x,y,kind,resolution);
  const t=api.table('dho_spectrum',['frequency_THz','intensity','fit','residual']);
  x.forEach((v,i)=>t.push([v,y[i],dho?.fit[i]??null,dho?y[i]-dho.fit[i]:null]));
  if(!dho){warnings.add('dho_unresolved');return;}
  const {f,g,rel,overdamped,unresolved,bad,overlap,lifetime}=dho;
  if(overdamped)warnings.add('dho_overdamped');
  if(unresolved)warnings.add('dho_unresolved');
  if(bad)warnings.add('dho_mismatch');
  const se=field=>{
    const a=blocks.filter(Boolean).map(d=>d[field]),n=a.length;
    if(n<2||n!==blocks.length)return null;
    const mean=sum(a)/n;
    return Math.sqrt(sum(a.map(x=>(x-mean)**2))/(n*(n-1)));
  };
  const blockError=se('f'),unstable=blocks.length>0&&
    (blockError==null||blockError>g/2||blocks.some(d=>!d||d.overdamped||d.bad||d.unresolved));
  if(unstable)warnings.add('dho_blocks');
  api.table('dho_fit',['f0_THz','gamma_over_2pi_THz','f0_meV','gamma_meV','reference_THz','shift_THz',
    'relative_RMSE','overdamped','unresolved','overlap','amplitude_tau_ps','blocks','f0_SE_THz','gamma_SE_THz'])
    .push([f,g,f*hMeV,g*hMeV,reference,reference==null?null:f-reference,rel,+overdamped,+unresolved,+overlap,
      unstable?null:lifetime,blocks.length,blockError,se('g')]);
}

export function modePower({api,s,rows,f,masses,grid,warnings},modes){
  const target=modes[(s.branch||modes.length)-1];
  if(!target||target.rigid||target.frequency<=0)
    fail('请选择正频率的非平移模态。','Select a positive-frequency internal mode.');
  const group=modes.filter(m=>!m.rigid&&m.frequency>0&&Math.abs(m.frequency-target.frequency)<=s.degeneracy);
  const t=api.table('projected_modes',['mode','harmonic_THz']);
  const traces=group.map(m=>{
    t.push([modes.indexOf(m)+1,m.frequency]);
    return rows.map(r=>r.frame.atoms.reduce((v,a,i)=>v+Math.sqrt(masses[i])*dot(a.velocity,m.real.slice(3*i,3*i+3)),0));
  });
  const lo=Math.max(0,target.frequency-s.halfWidth),hi=target.frequency+s.halfWidth;
  function block(g,start){
    const spectrum=array(g.bins),x=[],y=[];
    for(const trace of traces)g.add(spectrum,g.transform(trace.slice(start,start+g.n)));
    g.frequency.forEach((v,i)=>{
      if(v>=lo&&v<=hi){x.push(v);y.push(spectrum[i]);}
    });
    return {x,y,spectrum};
  }
  const {x,y,spectrum}=block(grid,0);
  const all=api.table('mode_power',['frequency_THz','mass_power_u_A2_fs2_THz']);
  grid.frequency.forEach((v,i)=>all.push([v,spectrum[i]]));
  if(target.frequency>grid.frequency.at(-1)||x.length<8){warnings.add('dho_unresolved');return;}
  const chunks=[],n=Math.floor(rows.length/s.blocks);
  if(n>=8){
    const g=spectralGrid(n,grid.dt,s.window);
    for(let i=0;i<s.blocks;i++){
      const {x,y}=block(g,i*n);
      chunks.push(fitDho(x,y,'velocity',g.resolution));
    }
  }
  if(!chunks.length){warnings.add('dho_blocks');chunks.push(...Array(s.blocks).fill(null));}
  recordFit(api,warnings,x,y,'velocity',grid.resolution,target.frequency,chunks);
}
