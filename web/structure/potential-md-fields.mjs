import {restraintEvidence,restraintWarning} from './potential-md-energy.mjs';
// Per-frame observables shared by the result plot, data table and MD diagnostics.
// Only named measurements are allowed here. Trial counters, running means,
// prescribed loads and production summaries are not independent observations.
const dimensions={
  a_A:['晶胞长度 a','Cell length a','Å'],b_A:['晶胞长度 b','Cell length b','Å'],c_A:['晶胞长度 c','Cell length c','Å'],
  b_a:['轴比 b/a','Ratio b/a',''],c_a:['轴比 c/a','Ratio c/a',''],
  alpha_deg:['晶胞角 α','Cell angle α','°'],beta_deg:['晶胞角 β','Cell angle β','°'],gamma_deg:['晶胞角 γ','Cell angle γ','°'],
  area_A2:['底面积 |a × b|','Area |a × b|','Å²'],height_A:['垂直高度','Perpendicular height','Å']
};
const extended={
  heat_to_atoms_eV:['原子累计吸热','Cumulative heat to atoms','eV'],
  bath_eV:['热浴能量','Bath energy','eV'],
  piston_rate_per_fs:['活塞速率','Piston rate','fs⁻¹'],
  piston_eV:['活塞能量','Piston energy','eV'],
  invariant_eV:['系综守恒量','Ensemble invariant','eV'],
  drift_eV:['守恒量漂移','Invariant drift','eV']
};
const axes=['xx','yy','zz','yz','xz','xy'];
const constrained={
  restraint_eV:['约束附加能','Restraint energy','eV'],
  extended_total_eV:['含约束能的总能量','Total with restraints','eV'],
  extended_change_eV:['含约束能的能量变化','Energy change with restraints','eV']
};

export function mdField(table,column,tr){
  const id=table+'.'+column;
  const measure=(entry,group)=>({id,table,column,group,label:tr(entry[0],entry[1]),unit:entry[2]});
  if(table==='rattle'&&Object.hasOwn(constrained,column))
    return {...measure(constrained[column],tr('约束动力学','Constrained dynamics')),
      ...(column==='extended_change_eV'?{cumulative:true,trendNote:tr('相对于首帧的能量变化。仅展示趋势和分块均值。',
        'Energy change relative to the first frame. Only trends and block means are shown.')}:{})};
  if(table==='displacement'&&column==='MSD_A2')
    return {...measure(['均方位移','Mean squared displacement','Å²'],tr('位移','Displacement')),
      cumulative:true,
      trendNote:tr('均方位移从整条轨迹的初始帧算起，切换阶段不重置。仅展示趋势和分块均值。',
        'MSD uses the initial frame of the entire run, even after a stage change. Only trends and block means are shown.'),
      note:tr('三维周期体系按初始晶胞计算位移，扣除晶胞整体形变。','For 3D periodic systems, positions are mapped to the initial frame’s cell to remove affine cell deformation.')};
  if(table==='ensemble_trace'&&Object.hasOwn(extended,column))
    return {...measure(extended[column],tr('系综与控温控压','Ensemble and baths')),
      cumulative:column==='heat_to_atoms_eV'};
  if(table==='ensemble_cell'){
    if(Object.hasOwn(dimensions,column))return measure(dimensions[column],tr('晶胞','Cell'));
    if(column==='external_work_eV')return measure(['外载能量项','Load energy term','eV'],tr('系综与控温控压','Ensemble and baths'));
    if(column.startsWith('green_')){
      const axis=column.slice(6);
      if(axes.includes(axis))return measure(['格林应变 '+axis,'Green strain '+axis,''],tr('应变','Strain'));
    }
    const axis=/^(external_)?P_(..)_GPa$/.exec(column);
    if(!axis||!axes.includes(axis[2]))return;
    if(axis[1])return {...measure(['外加压力 '+axis[2],'Applied pressure '+axis[2],'GPa'],tr('外载','External load')),
      observed:'ensemble_cell.P_'+axis[2]+'_GPa'};
    return {...measure(['瞬时压力 '+axis[2],'Instantaneous pressure '+axis[2],'GPa'],tr('压力张量','Pressure tensor')),
      sign:'compression_positive',note:tr('瞬时压力含动能项，压缩为正。','Instantaneous pressure includes the kinetic term. Compression is positive.')};
  }
  if(table==='stress'){
    const axis=column.replace(/_GPa$/,'');
    const index=axes.indexOf(axis);
    if(index>=0&&column===axis+'_GPa')return {...measure(['静态应力 '+axis,'Static stress '+axis,'GPa'],tr('应力张量','Stress tensor')),
      id:'stress'+index,sign:'tension_positive',note:tr('静态应力不含动能项，拉伸为正。','Static stress excludes the kinetic term. Tension is positive.')};
  }
}

// Join sparse tables by the actual frame id, not by list position or step
// alone. The same step can occur in more than one run.
function indexRows(packet,table,key){
  const {columns,rows}=table,byFrame=new Map();
  const frame=columns.indexOf('frame'),step=columns.indexOf('step'),time=columns.indexOf('time_fs'),stage=columns.indexOf('stage');
  const replica=key==='replica_trace',run=columns.indexOf('replica_id'),seed=columns.indexOf('seed_id');
  // Protocol displacement stores frame, time and stage but no step column.
  if(frame<0||key!=='stress'&&time<0||key!=='stress'&&key!=='displacement'&&step<0||
    (key==='ensemble_trace'||replica||key==='displacement')&&stage<0||replica&&(run<0||seed<0))return null;
  for(const row of rows){
    const i=row[frame],r=packet.rows[i];
    if(!Number.isSafeInteger(i)||!r||byFrame.has(i)||
      step>=0&&row[step]!==r.step||time>=0&&row[time]!==r.timeFs||stage>=0&&row[stage]!==r.stage)return null;
    if(replica&&(row[run]!==r.segment+1||row[seed]!==packet.settings.seedList?.[r.segment]))return null;
    if(packet.settings.mode==='trajectoryWatch'&&key!=='stress'&&r.segment!==0)return null;
    byFrame.set(i,row);
  }
  return byFrame;
}

const traceTables=['ensemble_trace','ensemble_cell','replica_trace','displacement'];
function issue(key,tr){
  return key+tr(' 帧号重复或与轨迹的时间、步号或运行段不符。',' has duplicate frame IDs or inconsistent trajectory references.');
}

// The raw file and raw table keep their original order. The plot uses the
// same frame order as its cursor and diagnostics, with a break at a lost row.
export function alignedMdTable(packet,table,key,tr,onError){
  if(key==='rattle'){
    const check=restraintEvidence(packet,{...packet.tables,rattle:table});
    if(check?.valid===false){onError?.(restraintWarning(tr));return null;}
    if(check)return {columns:table.columns,rows:packet.rows.map(r=>check.rows.get(r.index))};
  }
  if(!traceTables.includes(key))return table;
  const indexed=indexRows(packet,table,key);
  if(!indexed){onError?.(issue(key,tr));return null;}
  const n=packet.settings.mode==='trajectoryWatch'?packet.segments[0].count:packet.rows.length;
  return {columns:table.columns,rows:Array.from({length:n},(_,i)=>indexed.get(i)??null)};
}

export function linkedMdFields(packet,tables,opt,tr){
  const fields=[],warnings=[];
  const check=restraintEvidence(packet,tables);
  if(check?.valid===false){
    if(opt.table==='rattle')throw Error(restraintWarning(tr));
    warnings.push(restraintWarning(tr));
  }
  for(const key of ['stress',...traceTables,...(check?.valid?['rattle']:[])]){
    const t=tables[key];
    if(!t)continue;
    const rows=key==='rattle'?check.rows:indexRows(packet,t,key);
    if(!rows){
      const msg=issue(key,tr);
      if(opt.table===key)throw Error(msg);
      warnings.push(msg);
      continue;
    }
    t.columns.forEach((column,j)=>{
      const field=mdField(key,column,tr);
      if(field&&!field.observed)fields.push({field,get:r=>rows.get(r.index)?.[j]??NaN});
    });
  }
  return {fields,warnings};
}
