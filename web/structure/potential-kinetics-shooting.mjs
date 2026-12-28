// Configurational committor. See the first-exit construction in
// https://www.plumed.org/doc-v2.9/user-doc/html/_c_o_m_m_i_t_t_o_r.html
import {atomicWeight} from './atomic-weights.mjs';
import {nearestImageSolver,sub} from './periodic-distance.mjs';
import {pressureFactor} from './energy-calculator.mjs';
import {ACCEL,KB,kinetic,randomState,randomStream,thermalNoise} from './potential-ensemble-bath.mjs';
import {atomNumber,checkBudget} from './potential-study.mjs';
import {validateForces} from './potential-phonons.mjs';
import {budget,check,ensure} from './potential-kinetics-common.mjs';

export function prepare(f,s){
  const n=f.atoms.length;
  const i=atomNumber(s.atomA,n)-1,j=atomNumber(s.atomB,n)-1;
  ensure(i!==j,'请选择两个不同的原子行号。','Choose two different site rows.');
  const distance=s.coordinate==='distance';
  const axis=['x','y','z'].indexOf(s.coordinate);
  const nearest=distance?nearestImageSolver(f.cell,f.pbc):null;
  function coordinate({atoms}){
    const d=sub(atoms[j].position,atoms[i].position);
    const value=distance?nearest(d)?.length:d[axis];
    ensure(Number.isFinite(value),'无法确定反应坐标，请核对边界和晶胞。','Cannot resolve the reaction coordinate. Check the cell and boundaries.');
    return value;
  }
  const start=coordinate(f);
  ensure((!distance||s.lowerA>=0)&&s.lowerA<start&&start<s.upperB,
    '初始坐标为 '+start.toPrecision(7)+' Å，须严格位于 A 和 B 之间。距离阈值不能为负。',
    'The initial value '+start.toPrecision(7)+' Å must lie strictly between the basins. Distance thresholds must be nonnegative.');
  const mass=f.atoms.map(a=>atomicWeight.get(a.element));
  ensure(mass.every(m=>Number.isFinite(m)&&m>0),'缺少有效原子质量。','Valid atomic masses are required.');
  const frames=s.shots*(1+Math.ceil(s.steps/s.saveEvery)),work=1+s.shots*s.steps;
  checkBudget(n,frames,work);
  budget(n<=128&&frames*(n+6)<=85000&&work<=150000);
  return {mass,start,coordinate,work};
}

// Wilson score limits, conditional on having reached either basin.
function split(a,b){
  const n=a+b;
  if(!n)return [null,null,null];
  const p=b/n,z=1.959963984540054,z2=z*z,d=1+z2/n;
  const center=(p+z2/(2*n))/d,span=z*Math.sqrt((p*(1-p)+z2/(4*n))/n)/d;
  return [p,b===0?0:center-span,a===0?1:center+span];
}

export async function execute({api,s,f,plan,notes,options}){
  const {mass,start,coordinate}=plan,n=mass.length,dof=3*(n-1);
  const rng=randomStream(randomState(s.seed)),kT=KB*s.temperature;
  const summary=api.table('shooting_summary',['first_A','first_B','unresolved','a_fraction','b_fraction','unresolved_fraction',
    'b_resolved','wilson_low','wilson_high','b_lower','b_upper','start_A','max_drift_eV']);
  const hits=api.table('shooting_hits',['frame','shot','first_A','first_B','unresolved','step','time_fs','coordinate_A',
    'initial_K','max_drift_eV','b_resolved','wilson_low','wilson_high','unresolved_fraction']);
  const trace=api.table('shooting_trace',['frame','shot','step','time_fs','coordinate_A','drift_eV']);
  // Reuse only the force at the identical start. Velocities are sampled afresh
  // for every independent draw, without rescaling the sampled kinetic energy.
  const initial=await api.predict(f);
  validateForces(initial,n);
  let a=0,b=0,peak=0;
  for(let shot=1;shot<=s.shots;shot++){
    check(options);
    const series=[],points=[];
    let r=initial,x=start,last=0,maxDrift=0;
    const v=thermalNoise(mass,kT,rng),K0=kinetic(v,mass),E0=K0+initial.energy;
    const kick=()=>{
      for(let i=0;i<n;i++)for(let k=0;k<3;k++)v[i][k]+=.5*s.dt*ACCEL*r.forces[i][k]/mass[i];
    };
    for(let step=0;step<=s.steps;step++){
      if(step){
        kick();
        const atoms=r.frame.atoms.map((atom,i)=>({...atom,position:atom.position.map((x,k)=>x+s.dt*v[i][k])}));
        r=await api.predict({...f,atoms});
        validateForces(r,n);
        kick();
        x=coordinate(r.frame);
      }
      const K=kinetic(v,mass),E=K+r.energy,drift=E-E0;
      ensure(Number.isFinite(E)&&Math.abs(E)<1e40,'动力学数值失稳，请减小时间步并检查初始构型。','Unstable dynamics. Use a shorter step and check the starting geometry.');
      maxDrift=Math.max(maxDrift,Math.abs(drift));
      // Test hits on every step, even when intermediate frames are omitted.
      const hit=x<=s.lowerA||x>=s.upperB;
      if(step%s.saveEvery===0||hit||step===s.steps){
        const atoms=r.frame.atoms.map((atom,i)=>({...atom,velocity:v[i].slice()}));
        const instantPressure=r.volume>0&&Number.isFinite(r.pressure)?r.pressure+2*K*pressureFactor/(3*r.volume):null;
        trace.push([api.index+series.length,shot,step,step*s.dt,x,drift]);
        series.push({...r,frame:{...r.frame,atoms}});
        points.push({step,timeFs:step*s.dt,kineticEnergy:K,totalEnergy:E,temperature:2*K/(dof*KB),
          energyDrift:drift,instantPressure});
        last=step;
      }
      if(hit)break;
    }
    const inA=+(x<=s.lowerA),inB=+(x>=s.upperB);
    a+=inA;b+=inB;
    peak=Math.max(peak,maxDrift);
    api.segment(series,points);
    hits.push([api.index-1,shot,inA,inB,1-inA-inB,last,last*s.dt,x,2*K0/(dof*KB),
      maxDrift,...split(a,b),(shot-a-b)/shot]);
  }
  const total=s.shots,u=total-a-b;
  summary.push([a,b,u,a/total,b/total,u/total,...split(a,b),b/total,(b+u)/total,start,peak]);
  notes.add('shoot_conditional');
  if(total>192)notes.add('shoot_plot');
  if(u)notes.add('shoot_unresolved');
  if(peak>.01*.5*dof*kT)notes.add('shoot_drift');
}
