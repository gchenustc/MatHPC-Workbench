// Multiple-origin Einstein slopes. Lag bins overlap, so the fit residual is
// NOT an uncertainty. Resample contiguous time blocks with all ions kept
// together. See McCluskey et al. https://arxiv.org/abs/2305.18244.
import {A,avg,budget,check,components,controls,det,e,ensure,field,frameFields,fromHistory,
  history,int,kb,line,mul,opt,se,spec,sum,text,times,voigt,zero,zero6} from './potential-transport-common.mjs';
import {nearestImageSolver,norm,sub} from './periodic-distance.mjs';
import {symmetricEigen} from './potential-spectrum.mjs';
import {atomicWeight} from './atomic-weights.mjs';
import {rand} from './potential-study.mjs';

const seriesFields=[
  text('species','迁移元素（空为全部）','Mobile species (empty for all)'),
  opt('drift','平动修正','Translation removal',[
    ['auto','其余元素质心，若全选则整体质心','Other species COM, total COM if all selected'],
    ['total','整体质心','Total COM'],['none','不扣除','None']]),
  int('firstLag','最短拟合间隔（帧）','First fit lag (frames)',2,1,4095),
  int('lastLag','最长拟合间隔（0 自动）','Last fit lag (0 auto)',0,0,4096),
  field('jumpA','可分辨迁移距离 (Å)','Resolved motion (Å)',1,.001,100,{more:true}),
  int('blocks','重采样分块','Resampling blocks',8,4,32,{more:true}),
  int('discard','生产段再丢弃几帧','Skip production frames',0,0,29999,{more:true}),...frameFields];
export const catalogue={
  diffusionTensor:spec('扩散张量与主轴','Diffusion tensor and axes',
    '从内置定胞展开轨迹拟合。需先确认生产段平稳。筛查幂律、线性、正定性、独立时段迁移次数。区间来自整块自助法，请改变块长复核。',
    'Use stationary, fixed-cell unwrapped MD. Screen power, linearity, tensor and resolved displacements. Check block-bootstrap intervals against other block sizes.',seriesFields),
  ionConduction:spec('离子电导与协同运动','Ionic conduction and cooperative motion',
    '选择一种载流元素。电荷未知时仅分析几何。电导以其余组分作背景，集体值包含粒子间关联。初始位点用作驻留参考，首末驻留被截断。',
    'Choose one carrier species. A missing charge gives geometry only. Collective conductivity includes correlations against the host. Initial sites are residence references. Edge dwell times are censored.',
    [...seriesFields,text('chargeE','输运电荷 (e，未知留空)','Transport charge (e, blank if unknown)'),
      field('temperature','稳定温度 (K)','Stationary temperature (K)',300,1,10000,{when:v=>!!v.chargeE}),
      field('binA','位移分箱 (Å)','Displacement bin (Å)',.15,.01,5,{more:true}),
      field('captureA','位点捕获半径 (Å)','Site capture radius (Å)',.8,.01,10,{more:true})])
};
export function settings(v,extra){
  const s=controls(catalogue[v.task],v);
  ensure(!s.species||/^[A-Z][a-z]?$/.test(s.species));
  if(s.chargeE){
    ensure(/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(s.chargeE)&&Math.abs(+s.chargeE)>0&&Math.abs(+s.chargeE)<=20,
      '输运电荷需非零，未知时请留空。','Enter a nonzero transport charge, or leave it blank if unknown.');
    s.chargeE=+s.chargeE;
  }
  const c=history(v,s,extra.packet,true),rows=c.payload.rows,n=rows.length;
  const atoms=rows[0].frame.atoms;
  ensure(!s.species||atoms.some(a=>a.element===s.species),'未找到迁移元素。','Mobile species not present.');
  ensure(!s.chargeE||s.species&&atoms.some(a=>a.element!==s.species)&&s.drift==='auto',
    '电导需指定一种载流元素，并按其余组分去漂移。','Choose one carrier species and remove the host drift for conductivity.');
  c.lastLag=s.lastLag||Math.min(512,n-1,Math.max(8,Math.floor(n/(4*s.blocks))));
  ensure(c.lastLag<n&&c.firstLag<=c.lastLag,'请缩短拟合区间。','Shorten the fit range.');
  const m=atoms.filter(a=>!s.species||a.element===s.species).length;
  budget(n*m*c.lastLag<25000000&&(!s.binA||n*m*m<12000000));
  return c;
}

function fit(msd,from,dt){
  const rows=msd.slice(from),x=rows.map(r=>r[0]*dt);
  const y=rows.map(r=>r[1]+r[2]+r[3]);
  const f=line(x,y),power=y.every(z=>z>0)?line(x.map(Math.log),y.map(Math.log)).slope:null;
  const slopes=times(7,i=>.5*line(x,rows.map(r=>r[1+i])).slope);
  const [a,b,c,d,g,h]=slopes,trace=f.slope/6;
  const {values,vectors}=symmetricEigen([[a,h,g],[h,b,d],[g,d,c]]);
  return {f,power,values,vectors,D:[trace,...slopes.slice(0,6),slopes[6]/3]};
}
function moments(pos,max,checkPoint){
  const n=pos.length,m=pos[0].length;
  return times(max+1,l=>{
    checkPoint();
    const sums=zero6();
    let collective=0;
    for(let i=l;i<n;i++){
      let x=0,y=0,z=0;
      for(let j=0;j<m;j++){
        const a=pos[i][j],b=pos[i-l][j],dx=a[0]-b[0],dy=a[1]-b[1],dz=a[2]-b[2];
        x+=dx;y+=dy;z+=dz;
        sums[0]+=dx*dx;sums[1]+=dy*dy;sums[2]+=dz*dz;
        sums[3]+=dy*dz;sums[4]+=dx*dz;sums[5]+=dx*dy;
      }
      collective+=x*x+y*y+z*z;
    }
    return [l,...mul([...sums,collective],1/(m*(n-l)))];
  });
}
function bootstrap(D){
  const random=rand(1523),N=D.length;
  const resampled=times(1000,()=>{
    const rows=times(N,()=>D[Math.floor(random()*N)]);
    return D[0].map((_,i)=>avg(rows.map(r=>r[i])));
  });
  return D[0].map((_,i)=>{
    const sample=resampled.map(r=>r[i]).sort((a,b)=>a-b);
    return [se(D.map(r=>r[i])),sample[24],sample[974]];
  });
}
function ion(api,pos,indices,s,result,valid){
  const {f,rows}=api,n=pos.length,m=indices.length,L=s.lastLag,dt=s.intervalFs;
  const V=Math.abs(det(f.cell)),D=result.D[0];
  const cancelled=api.run.tables.diffusion_msd.rows.every(r=>r.at(-1)<=1e-24*Math.max(r[2],1e-30));
  const C=cancelled?0:result.D[7];
  const t=api.table('ion_transport',['carrier_count','volume_A3','temperature_K','charge_e','self_cm2_s',
    'collective_cm2_s','nernst_einstein_S_m','collective_S_m','collective_over_NE']);
  const c=s.chargeE?m*s.chargeE**2*e/(V*1e-30*kb*s.temperature)*1e-5:null;
  const collective=valid&&(cancelled||C>0&&line(times(L-s.firstLag+1,i=>i),
    api.run.tables.diffusion_msd.rows.slice(s.firstLag).map(r=>r.at(-1))).r2>=.85);
  t.push([m,V,s.temperature??null,s.chargeE||null,valid?D*.1:null,collective?C*.1:null,
    c&&valid?c*D:null,c&&collective?c*C:null,collective?C/D:null]);
  const hist=api.table('ion_van_hove',['lag_fs','r_A','radial_self_per_A','G_self_per_A3','samples']);
  for(const lag of new Set([1,s.firstLag,L])){
    const bins=new Map();
    for(let i=lag;i<n;i++)for(let j=0;j<m;j++){
      const b=Math.floor(norm(sub(pos[i][j],pos[i-lag][j]))/s.binA);
      bins.set(b,(bins.get(b)??0)+1);
    }
    budget(bins.size<10000);
    for(const b of [...bins.keys()].sort((a,b)=>a-b)){
      const prob=bins.get(b)/((n-lag)*m),shell=4*Math.PI/3*((b+1)**3-b**3)*s.binA**3;
      hist.push([dt*lag,(b+.5)*s.binA,prob/s.binA,prob/shell,bins.get(b)]);
    }
  }
  const nearest=nearestImageSolver(f.cell,f.pbc);
  const events=api.table('ion_residence',['frame','atom','site_atom','first_frame','duration_fs','censored']);
  const edges=api.table('ion_jumps',['from_atom','to_atom','count']);
  const map=new Map();
  for(let j=0;j<m;j++){
    let old=-1,start=0,prior=-1;
    for(let i=0;i<=rows.length;i++){
      let current=-1,min=s.captureA;
      if(i<n)for(let k=0;k<m;k++){
        const dist=nearest(sub(pos[i][j],pos[0][k]))?.length;
        ensure(Number.isFinite(dist));
        if(dist<min){current=k;min=dist;}
      }
      if(old===current)continue;
      if(old!==-1){
        events.push([i-1,indices[j]+1,indices[old]+1,start,(Math.min(i,n-1)-start)*dt,Number(!start||i===n)]);
        prior=old;
      }
      if(current!==-1&&prior!==-1&&current!==prior){
        const key=prior*m+current;
        map.set(key,(map.get(key)??0)+1);
      }
      start=i;old=current;
    }
  }
  for(const [key,count] of map)edges.push([indices[Math.floor(key/m)]+1,indices[key%m]+1,count]);
}

export function run(s,options){
  const api=fromHistory(s,options),{f,rows}=api,n=rows.length,dt=s.intervalFs;
  const all=f.atoms.map((a,i)=>i),idx=all.filter(i=>!s.species||f.atoms[i].element===s.species);
  const host=s.drift==='none'?[]:s.drift==='total'||idx.length===all.length?all:all.filter(i=>f.atoms[i].element!==s.species);
  const mass=host.map(i=>atomicWeight.get(f.atoms[i].element)),M=sum(mass);
  ensure(!host.length||M>0);
  const pos=rows.map(({frame:g})=>{
    const center=A.map(d=>host.length?sum(host.map((i,j)=>g.atoms[i].position[d]*mass[j]))/M:0);
    return idx.map(i=>sub(g.atoms[i].position,center));
  });
  const curve=api.table('diffusion_msd',['lag_fs','origins','msd_A2',...components.map(q=>q+'_A2'),'collective_A2']);
  const L=s.lastLag,msd=moments(pos,L,()=>check(options));
  for(const [l,...x] of msd)curve.push([l*dt,n-l,x[0]+x[1]+x[2],...x]);
  const sites=api.table('diffusion_sites',['frame','atom','peak_A','final_A','resolved_intervals']);
  let displacements=0;
  idx.forEach((atom,j)=>{
    let max=0,where=0,steps=0;
    for(let i=1;i<n;i++){
      const d=norm(sub(pos[i][j],pos[0][j]));
      if(d>max){max=d;where=i;}
      if(i%L===0&&norm(sub(pos[i][j],pos[i-L][j]))>=s.jumpA)steps++;
    }
    sites.push([where,atom+1,max,norm(sub(pos[n-1][j],pos[0][j])),steps]);
    displacements+=steps;
  });
  const fitAll=fit(msd,s.firstLag,dt),{D,f:reg,power,values,vectors}=fitAll;
  const B=s.blocks,size=Math.floor(n/B);
  const valid=!s.driven&&size>=2*L&&L-s.firstLag>=3&&displacements>=20&&power>=.7&&power<=1.3&&reg.r2>=.93&&D[0]>0;
  if(s.driven)api.run.summaries[0].points=rows.map(r=>({...r,warnings:[...(r.warnings??[]),'diffusionDriven']}));
  const summary=api.table('diffusion_fit',['first_lag_fs','last_lag_fs','power','r2','resolved_intervals','block_steps',
    'has_range','has_motion','is_linear','D_cm2_s','se_cm2_s','p025_cm2_s','p975_cm2_s','tensor_PSD']);
  const tensor=api.table('diffusion_tensor',['component','D_cm2_s','se_cm2_s','p025_cm2_s','p975_cm2_s']);
  const principal=api.table('diffusion_axes',['rank','D_cm2_s','x','y','z']);
  const psd=values[0]>=-1e-10*Math.max(...values.map(Math.abs));
  const ci=valid?bootstrap(times(B,i=>fit(moments(pos.slice(i*size,(i+1)*size),L,()=>check(options)),s.firstLag,dt).D)):null;
  summary.push([s.firstLag*dt,L*dt,power,reg.r2,displacements,size,Number(size>=2*L&&L-s.firstLag>=3),
    Number(displacements>=20),Number(power>=.7&&power<=1.3&&reg.r2>=.93),
    ...valid?mul([D[0],...ci[0]],.1):[null,null,null,null],valid?Number(psd):null]);
  if(valid&&psd){
    for(let i=1;i<=6;i++)tensor.push([i,...mul([D[i],...ci[i]],.1)]);
    for(let i=2;i>=0;i--)principal.push([3-i,values[i]*.1,...vectors[i]]);
  }
  if(s.mode==='ionConduction')ion(api,pos,idx,s,fitAll,valid);
  return api.finish();
}
