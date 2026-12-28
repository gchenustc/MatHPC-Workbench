import {compileRules} from './potential-rules.mjs';
import {matchesDynamicsCell,sameDynamicsLayout,uncoupledDynamics} from './potential-dynamics.mjs';

const soft=r=>r?.mode==='spring'||r?.mode==='range';
const agrees=(x,y)=>Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x-y)<=1e-9+1e-12*Math.abs(y);

export function restrainedMd(p){
  if(!['nve','nvt'].includes(p.settings.mode))return false;
  if(Array.isArray(p.settings.rules)&&p.settings.rules.some(soft)||p.tables?.restraint_forces)return true;
  return ['rattle','restraints'].some(key=>{
    const t=p.tables?.[key],i=t?.columns.indexOf('restraint_eV');
    return i>=0&&t.rows.some(r=>r[i]!==0);
  });
}
export const restraintWarning=tr=>tr('约束附加能缺失或不一致，无法核对含约束的总能量。',
  'Missing or inconsistent restraint energy. Total energy with restraints cannot be verified.');

function frameIndex(t,n,keys){
  if(!t||t.rows.length!==n)return null;
  const columns=['frame',...keys].map(k=>t.columns.indexOf(k));
  if(columns.some(i=>i<0||i!==t.columns.lastIndexOf(t.columns[i])))return null;
  const rows=new Map();
  for(const row of t.rows){
    const i=row[columns[0]];
    if(!Number.isSafeInteger(i)||i<0||i>=n||rows.has(i))return null;
    rows.set(i,row);
  }
  return {rows,columns};
}

// The raw thermo series excludes the restraint potential by design. Authorize
// corrected diagnostics only when both stored series agree with each geometry.
export function restraintEvidence(p,tables=p.tables){
  if(!restrainedMd(p))return null;
  const invalid={valid:false},n=p.rows.length,s=p.settings;
  if(s.integrator!=='rattle'||!Array.isArray(s.rules)||s.rules.length>64||p.segments.length!==1||!n)return invalid;
  if(s.mode==='nve'&&!uncoupledDynamics(s,p.rows))return invalid;
  const rules=s.rules.filter(soft);
  if(!rules.length||rules.length*n>200000)return invalid;
  const a=frameIndex(tables.rattle,n,['restraint_eV','extended_total_eV','extended_change_eV']);
  const b=frameIndex(tables.restraints,n,['physical_eV','restraint_eV','objective_eV']);
  if(!a||!b)return invalid;
  const [,penalty,total,change]=a.columns,[,physical,spring,objective]=b.columns;
  const byFrame=new Map();
  try{
    const compiled=compileRules(p.initial,rules,s);
    let start;
    for(const [i,r] of p.rows.entries()){
      if(!sameDynamicsLayout(p.initial,r.frame)||!matchesDynamicsCell(p.initial.cell,r.frame.cell))return invalid;
      if(r.index!==i||!Number.isFinite(r.kineticEnergy)||!agrees(r.totalEnergy,r.energy+r.kineticEnergy))return invalid;
      const u=compiled.restraintEnergy(r.frame),extended=r.totalEnergy+u;
      const x=a.rows.get(i),y=b.rows.get(i);
      start??=extended;
      if(!agrees(x[penalty],u)||!agrees(x[total],extended)||!agrees(x[change],extended-start)||
        !agrees(y[physical],r.energy)||!agrees(y[spring],u)||!agrees(y[objective],r.energy+u))return invalid;
      byFrame.set(i,extended);
    }
  }catch{return invalid;}
  return {valid:true,byFrame,rows:a.rows};
}
