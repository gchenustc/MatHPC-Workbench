// Periodic Bragg amplitudes or finite-cluster Debye scattering. Real,
// constant scattering lengths only. Intensities exclude instrument,
// form-factor, absorption and Lorentz–polarization corrections.
import {A,budget,check,controls,det,ensure,field,frameFields,fromHistory,history,int,mul,spec,sum,text,times,zero} from './potential-transport-common.mjs';
import {coordinateTransform} from './geometry-edit.mjs';
import {cross,dot,imagesWithinSolver,norm,sub} from './periodic-distance.mjs';

const specS=spec('散射、粉末峰与实空间分布','Scattering, powder peaks and pair distribution',
  '三维周期胞计算倒格峰，有限团簇用 Debye 和。强度按散射长度平方和归一，分量含交叉项的两倍。留空采用等权。PDF 为数密度分布。未校正仪器、偏振或变角形状因子。',
  'Reciprocal peaks for 3D periodic cells, Debye sum for finite clusters. Divide by sum of squared lengths. Cross channels include both orders. Blank means equal weights. Number-density PDF. No instrument, polarization or angle-dependent form factors.',
  [field('qMax','最大 q (1/Å)','Max q (1/Å)',8,.1,80),
    field('wavelength','波长 (Å)','Wavelength (Å)',1.5406,.001,100),
    text('lengths','恒定相干长度（例 Si=4.15 O=5.803）','Constant coherent lengths (e.g. Si=4.15 O=5.803)'),
    field('width','高斯标准差 (1/Å)','Gaussian σ (1/Å)',.04,.001,2,{more:true}),
    field('radius','距离上限 (Å)','Pair range (Å)',8,.1,100,{more:true}),
    int('grid','分箱数','Bins',400,40,4000,{more:true}),...frameFields]);
export const catalogue={scattering:specS};
export function settings(v,extra){
  const s=history(v,controls(specS,v),extra.packet),{rows}=s.payload;
  const f=rows[0].frame,labels=[...new Set(f.atoms.map(a=>a.element))].sort();
  ensure(rows.every(r=>r.frame.pbc.every(p=>p===f.pbc[0])),'只接受三维全周期或完全非周期。','Use either full 3D periodicity or no periodicity.');
  s.periodic=f.pbc[0];
  const m=new Map();
  for(const pair of s.lengths?s.lengths.split(/\s+/):[]){
    ensure(/^[A-Z][a-z]?=[+-]?(?:\d+\.?\d*|\.\d+)$/.test(pair));
    const [name,num]=pair.split('=');
    ensure(!m.has(name)&&labels.includes(name)&&Math.abs(+num)<1e5);
    m.set(name,+num);
  }
  ensure(!s.lengths||m.size===labels.length&&[...m.values()].some(x=>Math.abs(x)>1e-8),
    '请为每种元素提供一项散射长度，不能全部为零。','Supply one scattering length per species, not all zero.');
  s.labels=labels;s.weights=labels.map(x=>m.get(x)??1);
  const n=f.atoms.length;
  budget(rows.length*s.grid*labels.length**2<60000&&n*n*rows.length*(s.periodic?1:s.grid)<15000000);
  if(s.periodic)ensure(s.width>=s.qMax/s.grid/2,'请提高 q 网格密度或增大峰宽。','Increase grid resolution or peak width.');
  return s;
}
const tau=2*Math.PI;
function angle(q,wavelength){
  const sin=q*wavelength/(2*tau);
  return sin<=1?360/Math.PI*Math.asin(sin):null;
}
export function run(s,options){
  const api=fromHistory(s,options),k=s.labels.length,dq=s.qMax/s.grid,dr=s.radius/s.grid;
  const ids=api.f.atoms.map(a=>s.labels.indexOf(a.element)),w=s.weights;
  const norm2=sum(ids.map(i=>w[i]**2)),n=ids.length;
  const pairs=[];
  for(let i=0;i<k;i++)for(let j=i;j<k;j++)pairs.push([i,j]);
  const pair=(i,j)=>s.labels[i]+'_'+s.labels[j];
  const signal=api.table('scattering',['frame','q_inv_A','two_theta_deg',s.periodic?'powder_per_invA':'S_Debye',
    ...pairs.map(([i,j])=>'S_'+pair(i,j))]);
  const pdf=api.table('pair_pdf',['frame','r_A','ordered_pairs','pairs_per_atom_A','g_number','G_inv_A2']);
  const peaks=s.periodic?api.table('bragg',['frame','h','k','l','q_inv_A','d_A','two_theta_deg','intensity']):null;
  const q=times(s.grid,i=>(i+.5)*dq);
  let work=0;
  api.rows.forEach(({frame:f},frame)=>{
    check(options);
    const S=q.map(()=>new Float64Array(pairs.length)),dist=new Float64Array(s.grid),a=f.atoms;
    const rho=s.periodic?n/Math.abs(det(f.cell)):null;
    const count=(r,c)=>{if(r<s.radius)dist[Math.floor(r/dr)]+=c;};
    if(s.periodic){
      const inv=coordinateTransform(f.cell,f.origin),coords=a.map(x=>inv.toFractional(x.position).map(t=>t%1));
      const rb=A.map(i=>mul(cross(f.cell[(i+1)%3],f.cell[(i+2)%3]),tau/det(f.cell)));
      imagesWithinSolver(rb,f.pbc)(zero(),s.qMax,({length:r,shift:h})=>{
        if(!r)return;
        const p=Math.max(0,Math.ceil((r-6*s.width)/dq-.5)),u=Math.min(q.length-1,Math.floor((r+6*s.width)/dq-.5));
        budget(peaks.length<40000&&(work+=n+(u-p+1)*pairs.length)<20000000);
        const re=new Float64Array(k),im=new Float64Array(k);
        coords.forEach((x,j)=>{
          const theta=tau*dot(h,x);
          re[ids[j]]+=w[ids[j]]*Math.cos(theta);im[ids[j]]+=w[ids[j]]*Math.sin(theta);
        });
        const part=pairs.map(([i,j])=>(re[i]*re[j]+im[i]*im[j])*(i===j?1:2)/norm2);
        peaks.push([frame,...h,r,tau/r,angle(r,s.wavelength),(sum(re)**2+sum(im)**2)/norm2]);
        for(let b=p;b<=u;b++){
          const gauss=Math.exp(-.5*((r-q[b])/s.width)**2)/(Math.sqrt(tau)*s.width);
          part.forEach((x,j)=>S[b][j]+=gauss*x);
        }
      },()=>budget(++work<20000000));
      const enumerate=imagesWithinSolver(f.cell,f.pbc);
      for(let i=0;i<n;i++)for(let j=i;j<n;j++){
        enumerate(sub(a[i].position,a[j].position),s.radius,({length:r,shift})=>{
          if(i===j&&!shift.some(Boolean))return;
          ensure(r>1e-9);
          count(r,i===j?1:2);
        },()=>budget(++work<20000000));
      }
    }else{
      const channels=new Map(pairs.map(([i,j],b)=>[i*k+j,b]));
      for(let i=0;i<n;i++)for(let j=i;j<n;j++){
        const r=norm(sub(a[i].position,a[j].position)),x=ids[i],y=ids[j];
        if(i!==j){ensure(r>1e-9);count(r,2);}
        const b=channels.get(Math.min(x,y)*k+Math.max(x,y));
        const factor=w[x]*w[y]*(i===j?1:2)/norm2;
        for(let l=0;l<q.length;l++)S[l][b]+=factor*(i===j?1:Math.sin(q[l]*r)/(q[l]*r));
      }
    }
    for(let l=0;l<s.grid;l++){
      signal.push([frame,q[l],angle(q[l],s.wavelength),sum(S[l]),...S[l]]);
      const r=(l+.5)*dr,volume=4*Math.PI/3*((l+1)**3-l**3)*dr**3;
      const g=s.periodic?dist[l]/(volume*rho*n):null;
      pdf.push([frame,r,dist[l],dist[l]/(n*dr),g,s.periodic?4*Math.PI*r*rho*(g-1):null]);
    }
    options.progress?.({fraction:(frame+1)/api.rows.length});
  });
  return api.finish();
}
