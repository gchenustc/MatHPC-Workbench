import {maxForce,sameSites,sameGeometry} from './potential-comparison.mjs';
import {resultDat} from './potential-results.mjs';

const line=row=>row.map(v=>v??'NA').join('\t')+'\n';
// Keep text fields inert even for spreadsheet readers of a third-party archive.
const cell=v=>/^[\s]*[=+@-]/.test(v)?"'"+v:v;
export function comparisonTable(rows){
  const columns=['member','model_id','version','state','run_status','frames','segments','last_time_fs',
    'first_force_rmsd_vs_01_eV_A','first_max_force_eV_A','last_max_force_eV_A','last_epot_eV_atom',
    'last_minus_first_epot_eV_atom','last_pressure_GPa','pressure_kind','last_temperature_K','last_volume_A3_atom','sha256'];
  return line(columns)+rows.map(r=>line([r.index+1,r.model.id,cell(r.model.version),r.state,r.status,r.frames,r.segments,
    r.timeFs,r.initialForceRms,r.firstMaxForce,r.lastMaxForce,r.energyPerAtom,r.deltaPerAtom,r.pressure,
    r.pressure==null?null:r.timeFs==null?'configurational':'instantaneous',r.temperature,r.volumePerAtom,r.model.sha256])).join('');
}
export function seriesTable(entries){
  const columns=['member','frame','segment','step','time_fs','sites','epot_eV_atom','segment_delta_epot_eV_atom',
    'max_force_eV_A','temperature_K','instant_pressure_GPa','config_pressure_GPa','volume_A3_atom','status'];
  const lines=[line(columns)];
  for(const [i,{packet:p}] of entries.entries())if(p){
    for(const r of p.rows){
      const s=p.segments[r.segment],f=p.rows[s.start],n=r.frame.atoms.length;
      lines.push(line([i+1,r.index+1,r.segment+1,r.step,r.timeFs,n,r.energy/n,
        sameSites(f.frame,r.frame)?(r.energy-f.energy)/n:null,maxForce(r),r.temperature,
        r.instantPressure,r.pressure,r.volume==null?null:r.volume/n,s.status]));
    }
  }
  return lines.length===1?null:lines.join('');
}
export function firstForces(entries){
  const first=entries[0].packet?.rows[0];
  if(!first)return null;
  const columns=['member','row','id','element','dFx_eV_A','dFy_eV_A','dFz_eV_A','norm_eV_A'];
  const lines=[line(columns)];
  for(const [i,{packet:p}] of entries.entries()){
    const r=p?.rows[0];
    if(!i||!r||!sameGeometry(first.frame,r.frame))continue;
    for(const [a,atom] of first.frame.atoms.entries()){
      const v=r.forces[a].map((x,k)=>x-first.forces[a][k]);
      lines.push(line([i+1,a+1,atom.id,atom.element,...v,Math.hypot(...v)]));
    }
  }
  return lines.length===1?null:lines.join('');
}
export function velocityTable(frame,velocities){
  return resultDat({columns:['row','id','element','vx_A_fs','vy_A_fs','vz_A_fs'],
    rows:frame.atoms.map((a,i)=>[i+1,a.id,a.element,...velocities[i]])});
}
