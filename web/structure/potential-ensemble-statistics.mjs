// Online statistics over every production step, independently of saved
// frames. No assumption of independent samples or claims of convergence.
import {pressureFactor as GPa} from './energy-calculator.mjs';
import {KB} from './potential-ensemble-bath.mjs';
import {cellSamplingIssue} from './potential-ensemble-evidence.mjs';
import {cellMetrics,strain,voigt} from './potential-ensemble-cell.mjs';

const properties=['temperature','kineticEnergy','potentialEnergy','totalEnergy','volume','instantPressure','enthalpy'];
const labels=['T_K','K_eV','U_eV','E_eV','V_A3','P_GPa','H_eV'];
const pairs=['xx','yy','zz','yz','xz','xy'];
const statsColumns=['first_step','last_step','samples',...labels.map(k=>'mean_'+k),...labels.map(k=>'sd_'+k),
  'variance_K_eV2','expected_K_variance_eV2','variance_V_A6','kappa_estimate_per_GPa','cell_trials','cell_accepted','acceptance'];
export function blankStats(){
  return {count:0,means:Array(properties.length).fill(null),moments:Array(properties.length).fill(0),trials:0,accepted:0};
}
export function update(st,p){
  st.count++;
  if(p.volumeMove){st.trials++;if(p.volumeMove>0)st.accepted++;}
  properties.forEach((k,i)=>{
    const x=p[k];
    if(x===null)return;
    const old=st.means[i]??x,mean=old+(x-old)/st.count;
    st.means[i]=mean;
    st.moments[i]+=(x-old)*(x-mean);
  });
}
function statsRow(st,step,s){
  const vars=st.moments.map((m,i)=>st.count<2||st.means[i]===null?null:m/(st.count-1));
  const canonical=!!s.thermostat;
  const hydro=s.ensemble==='npt'&&['mc','scr','semi','flex'].includes(s.barostat);
  const kappa=hydro&&st.accepted>0&&vars[4]>0?vars[4]/(KB*s.temperature*GPa*st.means[4]):null;
  return [step-st.count+1,step,st.count,...st.means,...vars.map(v=>v===null?null:Math.sqrt(Math.max(0,v))),
    vars[1],canonical?s.dof*(KB*s.temperature)**2/2:null,vars[4],kappa,st.trials,st.accepted,
    st.trials?st.accepted/st.trials:null];
}
function table(columns){
  return {columns,rows:[]};
}
export function recorder(s,retainStep){
  const trace=table(['frame','step','time_fs','stage','dof','temperature_K','kinetic_eV','total_eV','enthalpy_eV',
    'pressure_GPa','volume_A3','heat_to_atoms_eV','bath_eV','piston_rate_per_fs','piston_eV','invariant_eV','drift_eV',
    'trials','accepted','acceptance','last_move','log_acceptance']);
  const cell=table(['frame','step','time_fs','a_A','b_A','c_A','b_a','c_a','alpha_deg','beta_deg','gamma_deg','area_A2','height_A',
    ...pairs.map(k=>'green_'+k),...pairs.map(k=>'P_'+k+'_GPa'),...pairs.map(k=>'external_P_'+k+'_GPa'),'external_work_eV']);
  const stats=table(statsColumns.slice()),blocks=table(statsColumns.slice());
  const tables={ensemble_trace:trace,ensemble_stats:stats,ensemble_blocks:blocks};
  const results=[],points=[],offset=s.payload?.checkpoint?.step??0;
  const last=offset+s.steps;
  const width=Math.max(1,Math.ceil((last-Math.max(offset,s.equilibration))/32));
  let block=blankStats();
  const warnings=new Set();
  function record(p,state){
    const {step,timeFs,stage,prediction:r}=p;
    for(const code of r.warnings??[])warnings.add(code);
    if(step>offset&&stage===2){
      update(block,p);
      if(block.count===width||step===last){
        blocks.rows.push(statsRow(block,step,s));
        block=blankStats();
      }
    }
    if(step!==offset&&step!==last&&step!==s.equilibration&&step%s.saveEvery!==0&&!retainStep?.(step))return;
    const i=results.length;
    const {kineticEnergy,totalEnergy,enthalpy,instantPressure,temperature,volumeMove,energyDrift,targetTemperature,targetPressure}=p;
    const {accepted,trials}=state;
    const codes=[...warnings];
    if(step===last){
      const stats=state.stats;
      const issue=stats.count?cellSamplingIssue(s,stats.trials,stats.accepted,stats.moments[4]):'ensembleNoProduction';
      if(issue)codes.push(issue);
    }
    warnings.clear();
    points.push({step,timeFs,stage,kineticEnergy,totalEnergy,enthalpy,instantPressure,temperature,volumeMove,
      energyDrift,targetTemperature,targetPressure,warnings:codes});
    results.push({...r,frame:p.frame});
    trace.rows.push([i,step,timeFs,stage,s.dof,temperature,kineticEnergy,totalEnergy,enthalpy,instantPressure,p.volume,
      p.heat,p.bathEnergy,p.pistonRate,p.pistonEnergy,p.invariant,p.invariantDrift,trials,accepted,
      trials?accepted/trials:null,volumeMove,p.logAcceptance]);
    if(r.volume!==null){
      tables.ensemble_cell=cell;
      cell.rows.push([i,step,timeFs,...cellMetrics(p.frame.cell),...voigt(strain(p.frame.cell,state.reference)),
        ...voigt(p.pressureTensor),...voigt(p.externalPressure),p.externalWork]);
    }
  }
  function finish(checkpoint){
    if(checkpoint.stats.count)stats.rows.push(statsRow(checkpoint.stats,last,s));
    const {payload,...saved}=s;
    return {settings:{...saved,checkpoint},series:[results],summaries:[{points,status:'completed'}],tables};
  }
  return {record,finish};
}
