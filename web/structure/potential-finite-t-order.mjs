import {coordinateTransform} from './geometry-edit.mjs';
import {nearestImageSolver,imagesWithinSolver,norm,sub,add,dot,cross} from './periodic-distance.mjs';
import {resultPrediction} from './potential-results.mjs';
import {choice,fail} from './potential-study.mjs';
import {append,scale,list,mean} from './potential-finite-t-common.mjs';

const unit=x=>scale(x,1/norm(x));
const vecmean=x=>scale(x.reduce(add,[0,0,0]),1/x.length);
const axes=f=>f.cell.map(unit);
const reduce=x=>x-Math.floor(x);
export function prepareOrder(f,s){
  const allowed=['',...f.atoms.map(a=>a.element)];
  for(const k of ['central','neighbor'])s[k]=choice(s[k].trim(),allowed);
  s.centers=f.atoms.flatMap((a,i)=>!s.central||s.central===a.element?[i]:[]);
  if(s.modeType==='vector'){
    const raw=list(s.vector,-1e8,1e8,f.atoms.length*3,false);
    if(raw.length!==f.atoms.length*3)fail('请为每行原子指定三个位移分量。','Supply three displacement components for each atom.');
    const q=f.atoms.map((_,i)=>raw.slice(3*i,3*i+3)),translation=vecmean(q);
    const v=q.flatMap(x=>sub(x,translation)),n=Math.hypot(...v);
    if(n<1e-9)fail('投影向量不可为零或整体平移。','The mode cannot vanish or be a rigid translation.');
    s.modeVector=scale(v,1/n);
  }
  if(s.modeType!=='tilt')return;
  const periods=list(s.periods,2,100,3,false),a=axes(f);
  const invalid=()=>fail('请使用正交赝立方八面体阵列，各轴重复数为偶数，检查中心、顶点和半径。',
    'Use an orthogonal pseudocubic array with even repeats. Check centers, vertices and radius.');
  if(periods.length!==3||periods.some(x=>x%2!==0)||periods.reduce((a,b)=>a*b)!==s.centers.length||
      a.some((v,i)=>a.some((w,j)=>i!==j&&Math.abs(dot(v,w))>1e-6)))invalid();
  const to=coordinateTransform(f.cell,f.origin).toFractional;
  const start=to(f.atoms[s.centers[0]].position);
  s.indices=s.centers.map(i=>{
    const x=sub(to(f.atoms[i].position),start).map((q,k)=>reduce(q)*periods[k]);
    if(x.some(q=>Math.abs(q-Math.round(q))>.2))invalid();
    return x.map((q,k)=>Math.round(q)%periods[k]);
  });
  if(new Set(s.indices.map(String)).size!==s.centers.length||structural(f,f,s).valid!==s.centers.length)invalid();
}
// All periodic images are included, even when two vertices have the
// same site identity in a short cell. Limit both search and output size.
export function neighbors(f,i,cutoff,element,solve){
  const bonds=[];
  let budget=100000;
  const overflow=()=>fail('近邻过多，请减小半径。','Too many neighbors. Reduce the cutoff.');
  f.atoms.forEach((a,j)=>{
    if(element&&a.element!==element)return;
    solve(sub(a.position,f.atoms[i].position),cutoff,({delta,length,shift})=>{
      if(i===j&&!shift.some(Boolean))return;
      if(length<1e-9||bonds.length>=64)overflow();
      bonds.push({j,delta,u:scale(delta,1/length)});
    },()=>{if(--budget<0)overflow();});
  });
  return bonds;
}
// Antisymmetric part of the local orientation, equal to sin(theta)
// times the rotation axis for a rigid octahedron. Reject ambiguous pairs.
function localTilt(bonds,axes,toReference){
  if(bonds.length!==6)return null;
  const pairs=axes.map(()=>[]);
  for(const b of bonds){
    const q=unit(toReference(b.delta)),c=axes.map(x=>dot(q,x)),val=Math.max(...c.map(Math.abs));
    if(val<=Math.SQRT1_2)return null;
    const i=c.findIndex(v=>Math.abs(v)===val),sign=+(c[i]>0);
    if(pairs[i][sign])return null;
    pairs[i][sign]=q;
  }
  const omega=scale(pairs.map(([a,b],i)=>cross(axes[i],unit(sub(b,a)))).reduce(add),.5);
  return axes.map(v=>dot(v,omega));
}
export function structural(ref,f,s){
  const old=coordinateTransform(ref.cell,ref.origin),current=coordinateTransform(f.cell,f.origin);
  const near=nearestImageSolver(ref.cell,ref.pbc);
  const dr=f.atoms.map((a,i)=>near(sub(old.toCartesian(current.toFractional(a.position)),ref.atoms[i].position)).delta);
  const center=vecmean(dr),d=dr.map(q=>sub(q,center));
  const projection=s.modeVector?d.flat().reduce((x,w,i)=>x+w*s.modeVector[i],0):null;
  const sol=imagesWithinSolver(f.cell,f.pbc),cn=[],m=[],r=[],angles=[];
  const frac=coordinateTransform(f.cell).toFractional,cart=coordinateTransform(ref.cell).toCartesian;
  for(const [k,i] of s.centers.entries()){
    const bonds=neighbors(f,i,s.cutoff,s.neighbor,sol);cn.push(bonds.length);
    if(!s.indices)continue;
    const t=localTilt(bonds,axes(ref),v=>cart(frac(v)));
    if(!t)continue;
    const q=s.indices[k],parity=q[0]+q[1]+q[2];
    r.push(scale(t,(-1)**parity));m.push(t.map((x,j)=>x*(-1)**(parity-q[j])));
    angles.push(norm(t)**2);
  }
  const valid=angles.length,ok=valid===cn.length;
  return {projection,rms:Math.sqrt(mean(d.map(x=>dot(x,x)))),cn:mean(cn),valid:s.indices?valid:null,
    tilt:ok?Math.sqrt(mean(angles)):null,M:ok?norm(vecmean(m)):null,R:ok?norm(vecmean(r)):null};
}
export async function order(ctx,f,packet){
  const {s,api,warn,options}=ctx;
  const ref=packet?.rows[0].frame??f;
  const profile=api.table('order_samples',['frame','segment','direction','step','time_fs','set_K','T_K','pressure_GPa',
    'rms_A','coordination','projection_A','octahedra','tilt_rms_sin','M_sin','R_sin']);
  const points=api.table('order_scan',['frame','segment','direction','sampled','set_K','T_K','rms_A','coordination',
    'projection_A','tilt_rms_sin','M_sin','R_sin']);
  const hysteresis=api.table('order_hysteresis',['frame','heating_frame','set_K','cool_minus_heat_coordination','delta_projection_A','delta_M','delta_R']);
  const up=new Map();
  const avg=(a,i)=>a.length&&a.every(r=>r[i]!==null)?mean(a.map(r=>r[i])):null;
  function analyze(rows,k,sign){
    const good=[];
    for(const [i,row] of rows.entries()){
      options.signal?.throwIfAborted?.();
      const x=structural(ref,row.frame,s);
      if(s.indices&&x.valid!==s.centers.length)warn('finiteOrder');
      const v=[api.index+i,k+1,sign,row.step,row.timeFs,row.targetTemperature,row.temperature,row.instantPressure,
        x.rms,x.cn,x.projection,x.valid,x.tilt,x.M,x.R];
      profile.push(v);
      if(packet||row.stage===2)good.push(v);
    }
    if(!good.length)return;
    const set=good.every(v=>v[5]===good[0][5])?good[0][5]:null;
    const entry=[good.at(-1)[0],k+1,sign,good.length,set,...[6,8,9,10,12,13,14].map(i=>avg(good,i))];
    points.push(entry);
    if(good.length<4)warn('finiteShort');
    if(sign===1)up.set(set,entry);
    if(sign===-1){
      const prev=up.get(set);
      hysteresis.push([entry[0],prev[0],set,...[7,8,10,11].map(i=>prev[i]===null||entry[i]===null?null:entry[i]-prev[i])]);
    }
  }
  if(packet){
    for(const [k,seg] of packet.segments.entries()){
      const rows=packet.rows.slice(seg.start,seg.start+seg.count);
      analyze(rows,k,0);
      api.segment(rows.map(r=>resultPrediction(packet,r.index)),rows.map(r=>({...r})),seg.status);
    }
  }else{
    let start=f;
    const schedule=[...s.T,...s.T.slice().reverse()];
    for(const [k,T] of schedule.entries()){
      const rows=[];
      const last=await ctx.sample(start,T,s.pressureGPa,a=>{
        if(a.step%s.every===0||a.step===s.steps)rows.push(a);
      },k?{start:'velocities'}:{});
      analyze(rows,k,k<s.T.length?1:-1);
      append(api,rows);
      start=last.frame;
    }
  }
  warn('finiteScan');
}
