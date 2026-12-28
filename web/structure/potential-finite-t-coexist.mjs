import {fail} from './potential-study.mjs';
import {coordinateTransform} from './geometry-edit.mjs';
import {imagesWithinSolver,dot} from './periodic-distance.mjs';
import {masses} from './potential-ensemble-settings.mjs';
import {randomState,randomStream,ACCEL,kinetic} from './potential-ensemble-bath.mjs';
import {KB,append,mean,scale,nextSeed} from './potential-finite-t-common.mjs';
import {neighbors} from './potential-finite-t-order.mjs';

const wrap=x=>x-Math.floor(x);
export function slab(f,s){
  const cell=[f.cell[0],f.cell[1],scale(f.cell[2],s.repeat)];
  const to=coordinateTransform(f.cell,f.origin).toFractional;
  const from=coordinateTransform(cell,f.origin).toCartesian;
  const atoms=[],active=[];
  for(let k=0;k<s.repeat;k++)for(const a of f.atoms){
    const v=to(a.position).map(wrap);
    v[2]=(v[2]+k)/s.repeat;
    const position=from(v);
    atoms.push({...a,id:atoms.length+1,position});
    active.push(Math.abs(v[2]-.5)<s.fraction/2);
  }
  if(!active.includes(true)||!active.includes(false))
    fail('分区后须同时有可动和固定原子。请增加重复数。','Both mobile and fixed sites are required. Increase repeats.');
  return {long:{...f,cell,atoms},active};
}
// Spherical-harmonic addition theorem. The common 13/4π normalization
// cancels for the normalized local q6 vectors used for bond correlations.
function overlap(a,b){
  let sum=0;
  for(const x of a)for(const y of b){
    const z=dot(x.u,y.u)**2;
    sum+=((231*z-315)*z+105)*z-5;
  }
  return sum/16;
}
export function solidProfile(f,s){
  const solve=imagesWithinSolver(f.cell,f.pbc),to=coordinateTransform(f.cell,f.origin).toFractional;
  const local=f.atoms.map((_,i)=>neighbors(f,i,s.cutoff,null,solve));
  const mag=local.map(a=>Math.sqrt(Math.max(0,overlap(a,a))));
  const bins=Array.from({length:s.slices},()=>[]);
  const flags=local.map((bonds,i)=>{
    let n=0;
    for(const {j} of bonds)if(mag[i]*mag[j]>1e-12&&overlap(bonds,local[j])>s.threshold*mag[i]*mag[j])n++;
    const z=wrap(to(f.atoms[i].position)[2]);
    const solid=+(n>=s.links);
    bins[Math.min(s.slices-1,Math.floor(z*s.slices))].push(solid);
    return solid;
  });
  const scores=bins.map(mean),occupied=scores.filter(x=>x!==null);
  const separated=occupied.length>=4&&occupied.some(x=>x>=.8)&&occupied.some(x=>x<=.2);
  return {flags,bins,scores,solid:mean(flags),separated};
}
// Constrained BAOAB for preparation only. No COM removal, because the
// frozen atoms are an external momentum reservoir. Redraw all momenta
// when releasing the slab into unconstrained NPH.
async function prepare(ctx,f,active){
  const {s,api}=ctx,rng=randomStream(randomState(nextSeed(s,1))),mass=masses(f);
  const a=Math.exp(-s.dt/50),noise=Math.sqrt(1-a*a),h=s.dt/2;
  const draw=i=>rng.normal()*Math.sqrt(ACCEL*KB*s.hot/mass[i]);
  const kick=(vel,r)=>vel.map((row,i)=>row.map((x,j)=>active[i]?x+h*ACCEL*r.forces[i][j]/mass[i]:0));
  let v=mass.map((_,i)=>[0,1,2].map(()=>active[i]?draw(i):0));
  const first=await api.predict(f);
  let r=first;
  for(let t=1;t<=s.prepare;t++){
    const u=kick(v,r);
    const w=u.map((row,i)=>row.map(x=>active[i]?a*x+noise*draw(i):0));
    const atoms=r.frame.atoms.map((atom,i)=>({...atom,position:atom.position.map((x,j)=>x+h*(u[i][j]+w[i][j]))}));
    r=await api.predict({...f,atoms});v=kick(w,r);
  }
  const n=active.filter(Boolean).length;
  const frame=api.segment([first,r],[{step:0},{step:s.prepare}])+1;
  const p=solidProfile(r.frame,s);
  api.table('slab_preparation',['frame','heated_sites','observed_K','heated_ordered','fixed_ordered']).push([frame,n,
    2*kinetic(v,mass)/(3*n*KB),mean(p.flags.filter((_,i)=>active[i])),mean(p.flags.filter((_,i)=>!active[i]))]);
  return r.frame;
}
export async function coexist(ctx,f){
  const {api,s,warn}=ctx;
  const {long,active}=slab(f,s),hot=await prepare(ctx,long,active);
  const profile=api.table('interface_profile',['frame','time_fs','slice','mid_c_fraction','count','ordered_fraction']);
  const raw=api.table('interface_trace',['frame','time_fs','production','T_K','P_GPa','solid_fraction','separated',
    'volume_A3','H_eV','piston_eV','invariant_drift_eV']);
  const saved=[],temps=[];
  let worst=0;
  await ctx.sample(hot,s.initialK,s.pressureGPa,p=>{
    if(p.stage===2)temps.push(p.temperature);
    worst=Math.max(worst,Math.abs(p.invariantDrift));
    if(p.step%s.every&&p.step!==s.steps)return;
    const frame=api.index+saved.length,x=solidProfile(p.frame,s);
    x.scores.forEach((y,i)=>profile.push([frame,p.timeFs,i+1,(i+.5)/s.slices,x.bins[i].length,y]));
    raw.push([frame,p.timeFs,+(p.stage===2),p.temperature,p.instantPressure,x.solid,+x.separated,
      p.volume,p.enthalpy,p.pistonEnergy,p.invariantDrift]);
    saved.push(p);
  },{ensemble:'nph',initialK:s.initialK,pistonK:s.initialK});
  append(api,saved);
  const q=raw.filter(row=>row[2]),n=Math.floor(q.length/2);
  const diff=n?mean(q.slice(-n).map(a=>a[5]))-mean(q.slice(0,n).map(a=>a[5])):null;
  api.table('interface_change',['frame','production_K','ordered_fraction_change','separated_snapshots','samples','max_invariant_drift_eV_atom'])
    .push([api.index-1,mean(temps),diff,q.filter(a=>a[6]).length,q.length,worst/hot.atoms.length]);
  if(n<4||temps.length<4*s.block)warn('finiteShort');
  if(!raw[0][6]||q.some(a=>!a[6]))warn('finiteOrder');
  warn('finiteCoexist');
}
