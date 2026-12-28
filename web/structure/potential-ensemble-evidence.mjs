// Production and block statistics each have their own trial counters.
// The integrator's lifetime counters also include equilibration.
export function cellSamplingIssue(s,trials,accepted,variance){
  if(s.ensemble!=='npt')return;
  if(trials===0)return 'ensembleNoCellTrial';
  if(accepted===0)return 'ensembleNoAcceptedCell';
  if(!(variance>0)&&['mc','scr','semi','flex'].includes(s.barostat))return 'ensembleNoVolumeSpread';
}

function evidence(s,table){
  if(!table||s.ensemble!=='npt'||!['ensembleRun','trajectoryWatch'].includes(s.mode))return;
  const columns=['cell_trials','cell_accepted','variance_V_A6'].map(k=>table.columns.indexOf(k));
  if(columns.some(i=>i<0))return;
  return row=>cellSamplingIssue(s,...columns.map(i=>row[i]));
}

// Some v1 runs wrote zero compressibility despite having no fluctuation
// sample. Keep the packet byte-reproducible while showing NA in derived data.
export function measuredStats(s,table){
  const issue=evidence(s,table),k=table.columns.indexOf('kappa_estimate_per_GPa');
  if(!issue||k<0)return table;
  const rows=table.rows.map(row=>{
    if(row[k]==null||!issue(row))return row;
    const corrected=row.slice();corrected[k]=null;
    return corrected;
  });
  return {...table,rows};
}

// Older finite-temperature grids used all production moves but computed
// volume errors from complete blocks only. Reconstruct that sampling set.
export function measuredThermalStates(s,states,blocks){
  if(s.mode!=='thermalGrid'||s.ensemble!=='npt'||!blocks)return states;
  const [id,se,accepted]=['frame','se_volume_A3','accepted'].map(k=>states.columns.indexOf(k));
  const frame=blocks.columns.indexOf('frame'),volume=blocks.columns.indexOf('mean_volume_A3');
  if(Math.min(id,se,accepted,frame,volume)<0)return states;
  const samples=new Map();
  for(const row of blocks.rows){
    if(!Number.isFinite(row[volume]))continue;
    const key=row[frame],item=samples.get(key)??{value:row[volume],n:0,varies:false};
    item.n++;
    item.varies||=item.value!==row[volume];
    samples.set(key,item);
  }
  return {...states,rows:states.rows.map(row=>{
    const item=samples.get(row[id]);
    if(row[se]==null||row[accepted]>0&&item?.varies&&item.n>=4)return row;
    const corrected=row.slice();corrected[se]=null;
    return corrected;
  })};
}

export function sharedReplicaStart(s){
  return s.mode==='seedReplicas'&&(s.initialK??s.temperature)===0;
}

export function samplingWarnings(p,keys,row){
  const s=p.settings;
  if(sharedReplicaStart(s))return ['replicaRest',...[...keys].filter(k=>k!=='replicaCheck'&&k!=='replicaRest')];
  if(row&&row.index!==p.segments[0].count-1)return keys;
  const t=p.tables.ensemble_stats,issue=evidence(s,t);
  if(!issue)return keys;
  const codes=new Set(keys);
  codes.delete('ensembleNoAcceptedCell');
  const reason=t.rows.length?issue(t.rows[0]):'ensembleNoProduction';
  if(reason)codes.add(reason);
  return [...codes];
}
