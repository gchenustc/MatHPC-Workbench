import {atomicWeight} from './atomic-weights.mjs';
import {calculatorFrame,pressureFactor} from './energy-calculator.mjs';
import {dot} from './periodic-distance.mjs';
import {fail} from './potential-study.mjs';
import {KB,bias,axesNames,deposit,emptyHistory,surface} from './potential-bias-history.mjs';
import {cellVolume} from './potential-bias-cv.mjs';

const acceleration=.009648533212331001; // (Å/fs²)/(eV/Å/amu)
const invalid=()=>fail('偏置演化得到无效数值，请检查步长、势函数与偏置强度。','Invalid biased dynamics. Check time step, potential and bias strength.');
export function random(state){
  function uniform(){
    state=(state+0x6d2b79f5)>>>0;
    let t=state;
    t=Math.imul(t^(t>>>15),t|1);
    t^=t+Math.imul(t^(t>>>7),t|61);
    return (((t^(t>>>14))>>>0)+.5)/4294967296;
  }
  return {get state(){return state;},uniform,normal:()=>Math.sqrt(-2*Math.log(uniform()))*Math.cos(2*Math.PI*uniform())};
}
function centered(v,m){
  const total=m.reduce((s,x)=>s+x,0);
  const cm=v[0].map((_,k)=>v.reduce((s,a,i)=>s+m[i]*a[k],0)/total);
  return v.map(a=>a.map((x,k)=>x-cm[k]));
}
export const control=s=>({temperature:s.temperature,pressure:s.ensemble==='npt'?s.pressureGPa:null});
// The COM momentum is projected out of both the integrator and the
// thermostat. The fractional COM stays fixed, leaving N-1 scaled sites.
export function volumeLog(n,vol,delta,energyChange,T,P){
  return (n-1)*Math.log1p(delta/vol)-(energyChange+P*delta/pressureFactor)/(KB*T);
}
export function simulation(api,f,s,rng,{history=emptyHistory(),restraint,velocities}={}){
  const m=f.atoms.map(a=>atomicWeight.get(a.element));
  const n=m.length,dt=s.dt;
  if(m.some(x=>!(x>0)))invalid();
  const gauss=(T,c=1)=>centered(m.map(x=>[0,0,0].map(()=>rng.normal()*Math.sqrt(c*KB*T*acceleration/x))),m);
  let v=velocities??gauss(s.temperature),r,b,move=0;
  const series=[],points=[];
  const kick=()=>centered(v.map((a,i)=>a.map((x,k)=>x+dt*.5*acceleration*(r.forces[i][k]+b.forces[i][k])/m[i])),m);
  async function evaluate(frame){
    const r=await api.predict(frame);
    if(!Number.isFinite(r.energy)||r.forces?.length!==n||!r.forces.every(a=>a.length===3&&a.every(Number.isFinite)))invalid();
    const b=bias(frame,s,history,restraint);
    if(!Number.isFinite(b.energy)||!b.forces.every(a=>a.every(Number.isFinite)))invalid();
    return {r,b};
  }
  // Symmetric proposal in volume, all atomic coordinates scaled. No strain
  // derivative needed by MC. Both states use identical bias history.
  async function barostat({temperature:T,pressure:P}){
    const vol=cellVolume(r.frame),delta=(2*rng.uniform()-1)*s.volumeWidth;
    move=-1;
    if(vol+delta<=0)return;
    const a=Math.cbrt(1+delta/vol),{origin,cell,atoms}=r.frame;
    const trial=await evaluate({...r.frame,cell:cell.map(q=>q.map(x=>x*a)),
      atoms:atoms.map(atom=>({...atom,position:atom.position.map((x,k)=>origin[k]+a*(x-origin[k]))}))});
    const du=trial.r.energy-r.energy+trial.b.energy-b.energy;
    if(Math.log(rng.uniform())<volumeLog(n,vol,delta,du,T,P)){
      r=trial.r;b=trial.b;move=1;
    }
  }
  return {
    series,points,get r(){return r;},get b(){return b;},get move(){return move;},
    async init(){({r,b}=await evaluate(f));},
    rescale(ratio){v=v.map(a=>a.map(x=>x*Math.sqrt(ratio)));},
    refresh(){b=bias(r.frame,s,history,restraint);},
    async advance(step,c){
      // Langevin BAOAB with COM projection. Do not wrap positions used by
      // the path coordinates. Keep velocities continuous at cell trials.
      const mid=kick(),bath=gauss(c.temperature,-Math.expm1(-2*dt/s.tauFs));
      v=mid.map((a,i)=>a.map((x,k)=>Math.exp(-dt/s.tauFs)*x+bath[i][k]));
      const atoms=r.frame.atoms.map((a,i)=>({...a,position:a.position.map((x,k)=>x+dt*.5*(mid[i][k]+v[i][k]))}));
      ({r,b}=await evaluate({...r.frame,atoms}));
      v=kick();
      move=0;
      if(c.pressure!==null&&step%s.interval===0)await barostat(c);
    },
    record(step,c,stage){
      const kinetic=v.reduce((t,a,i)=>t+.5*m[i]*dot(a,a)/acceleration,0);
      if(!Number.isFinite(kinetic))invalid();
      const atoms=r.frame.atoms.map((a,i)=>({...a,velocity:v[i].slice()}));
      series.push({...r,frame:{...r.frame,atoms}});
      points.push({step,timeFs:step*dt,temperature:2*kinetic/((3*n-3)*KB),kineticEnergy:kinetic,
        totalEnergy:kinetic+r.energy,targetTemperature:c.temperature,targetPressure:c.pressure,stage,
        volumeMove:c.pressure===null?null:move,
        instantPressure:r.pressure==null?null:r.pressure+2*kinetic*pressureFactor/(3*r.volume)});
    }
  };
}
export function biasTables(api,s){
  const samples=api.table('bias_samples',['frame','step','window',...axesNames(s),'bias_eV','adaptive_eV','wall_eV',
    'spring_eV','physical_plus_bias_eV',...axesNames(s).map(n=>'dBias_eV_per_'+n)]);
  const forces=api.table('bias_forces',['frame','atom','bias_x_eV_A','bias_y_eV_A','bias_z_eV_A',
    'sum_x_eV_A','sum_y_eV_A','sum_z_eV_A']);
  const stress=api.table('bias_stress',['frame','xx_GPa','yy_GPa','zz_GPa','yz_GPa','xz_GPa','xy_GPa','bias_P_GPa']);
  return (sim,index,step,window=null)=>{
    const {r,b}=sim;
    samples.push([index,step,window,...b.x,b.energy,b.potential,b.wall,b.spring,r.energy+b.energy,...b.slopes]);
    b.forces.forEach((a,i)=>forces.push([index,i+1,...a,...a.map((x,k)=>x+r.forces[i][k])]));
    if(r.volume!=null){
      const t=b.strain;
      const a=[[0,0],[1,1],[2,2],[1,2],[0,2],[0,1]].map(([i,j])=>(t[i][j]+t[j][i])*.5*pressureFactor/r.volume);
      stress.push([index,...a,-(a[0]+a[1]+a[2])/3]);
    }
  };
}
export async function adaptiveRun(api,frame,s,state,warn){
  const rng=random(state?.random??s.seed),history=state?structuredClone(state.history):emptyHistory();
  const sim=simulation(api,calculatorFrame(frame),s,rng,{history,velocities:state?.velocities});
  const record=biasTables(api,s),samples=[],first=state?.step??0,last=first+s.steps;
  const c=control(s);
  await sim.init();
  for(let step=first;step<=last;step++){
    if(step>first)await sim.advance(step,c);
    // On restart keep the connector geometry for inspection. Its bias is
    // the one used to advance, i.e. includes any last-step deposition.
    sim.record(step,c,1);
    const index=step-first;
    record(sim,index,step);
    if(step>first){
      samples.push({frame:index,step,x:sim.b.x,potential:sim.b.potential,wall:sim.b.wall});
      if(step%s.pace===0){
        deposit(history,s,sim.b.x,sim.b.potential,step);
        sim.refresh();
      }
    }
  }
  api.segment(sim.series,sim.points);
  api.table('bias_checkpoint',['frame','step','rng_uint32','kernel_count','log_pair_sum','log_weight_sum'])
    .push([s.steps,last,rng.state,history.kernels.length,history.logNorm,history.logWeights]);
  surface(api,s,history,samples,warn);
  warn(s.method==='explore'?'biasExplore':'biasEstimate');
  if(state)warn('biasRestart');
  if(s.walls)warn('biasWalls');
}
