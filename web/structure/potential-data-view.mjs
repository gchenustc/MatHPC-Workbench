import {mdField} from './potential-md-fields.mjs';
import {studyAxes,studyGroups,studyTableNames,studyColumnNames,studyPlotNames} from './potential-research-plots.mjs';
import {prettyNumber as fmt} from './research-ui.mjs';

const descriptions={...studyTableNames,
  restraints:['目标与附加能','Objective and restraints'],restraint_forces:['约束附加力','Restraint forces'],
  rattle:['约束动力学','Constrained dynamics'],constraint_scan:['逐点优化','Relaxed scan'],
  constraint_a:['长度约束','Length constraints'],constraint_deg:['角度约束','Angular constraints'],
  constraint_a3:['体积约束','Volume constraints'],constraint_fraction:['分数坐标约束','Fractional constraints'],
  constraint_ratio:['比值约束','Ratio constraints'],
  magnetic_sites:['位点磁矩','Site moments'],barostat_trials:['调压试探','Volume trials'],
  ranking:['候选排序','Candidate ranking'],phases:['逐压相对焓','Relative enthalpy'],crossings:['候选交点','Candidate crossings'],
  relaxation:['收敛过程','Convergence'],eos:['状态方程','Equation of state'],eos_curve:['拟合曲线','EOS fit'],
  lattice:['晶格与近邻','Cell and neighbors'],stages:['阶段摘要','Stages'],modes:['振动模式','Vibrations'],
  dispersion:['声子色散','Dispersion'],dos:['声子态密度','Phonon DOS'],thermal:['振动热力学','Vibrational thermodynamics'],
  stiffness:['弹性矩阵','Stiffness'],elasticity:['弹性模量','Elastic moduli'],strain:['应力应变','Stress–strain'],
  qha:['准谐近似','Quasi-harmonic approximation'],defects:['位点比较','Sites'],surface:['表面','Surface'],
  path:['反应路径','Energy path'],barrier:['能垒','Barriers'],dimer:['鞍点搜索','Saddle search'],dimer_mode:['末态负模方向','Final dimer orientation'],
  pes:['势能面','Energy surface'],probes:['应变采样','Strain probes'],kelvin:['刚度本征值','Kelvin spectrum'],
  material_raw:['原始刚度 C','Raw stiffness C'],material:['对称刚度 C','Symmetric stiffness C'],stability:['静水稳定性','Hydrostatic stability'],
  displacement:['均方位移','Mean squared displacement'],vibration_check:['振动诊断','Vibrational diagnostics'],
  vectors:['振型分量','Mode components'],wave_modes:['非 Γ 虚频','Non-Γ imaginary modes'],wave_vectors:['超胞振型','Supercell vectors'],
  phonon_dos:['声子态密度','Phonon DOS'],phonon_mesh:['声子网格','Phonon mesh'],vibrational_thermo:['振动热力学','Vibrational thermodynamics'],
  qha_samples:['自由能曲线','Free energy vs volume'],adsorption:['吸附能与位点','Adsorption sites'],
  interface:['界面结合与分离功','Interface and adhesion'],rejected:['已排除的采样','Excluded sites']
};
const axes={...studyAxes,barostat_trials:'time_fs',phases:'pressure_GPa',crossings:'pressure_GPa',ranking:'candidate',lattice:'target_GPa',qha_samples:'volume_A3',vectors:'atom',wave_vectors:'atom',probes:'strain_pct'};
const defaults={magnetic:'magnetic_sites.moment_abs_muB',phases:'phases.relative_eV_atom',screen:'ranking.delta_eV_atom',search:'ranking.delta_eV_atom',batch:'ranking.delta_eV_atom',
  cycle:'lattice.volume_A3_atom',pressure:'lattice.volume_A3_atom',uniaxial:'strain.stress_GPa',shear:'strain.stress_GPa',
  elastic:'kelvin.stiffness_GPa',gamma:'modes.frequency_THz',molecular:'modes.frequency_THz',phonons:'dispersion.frequency_THz',
  qha:'qha.volume_A3',neb:'path.delta_eV',cineb:'path.delta_eV',diffusion:'path.delta_eV',dimer:'dimer.delta_eV',
  pes1d:'pes.delta_eV',pes2d:'pes.delta_eV',quench:'displacement.MSD_A2',load:'targetPressure',anneal:'temperature',ramp:'temperature',protocol:'temperature',
  adsorb:'adsorption.relative_eV',adsorb2d:'adsorption.relative_eV',vacancy:'defects.relative_eV',substitution:'defects.relative_eV'};
export function initialCurve(p,opts,fallback){
  if(p.tables?.constraint_scan){
    for(const column of ['relative_eV','objective_eV']){
      const o=opts.find(item=>item.metric==='constraint_scan.'+column);
      if(o)return o.key;
    }
  }
  for(const metric of studyPlotNames(p.settings.mode)){
    const choice=opts.find(item=>item.metric===metric||item.key===metric);
    if(choice)return choice.key;
  }
  const id=defaults[p.settings.mode];
  if(!id)return fallback;
  return opts.find(o=>o.metric===id||o.key===id)?.key??(p.settings.mode==='qha'?opts.find(o=>o.metric==='qha_samples.static_eV')?.key:null)??fallback;
}
export function dataLabel(key,tr){
  return Object.hasOwn(descriptions,key)?tr(...descriptions[key]):key.replaceAll('_',' ');
}
const quantities={...studyColumnNames,
  component:['分量','Component'],rule:['约束序号','Rule'],restraint_eV:['附加能 (eV)','Restraint energy (eV)'],
  physical_eV:['物理势能或焓 (eV)','Potential energy or enthalpy (eV)'],objective_eV:['优化目标 (eV)','Objective (eV)'],
  enthalpy_eV:['焓 (eV)','Enthalpy (eV)'],converged:['已收敛','Converged'],dof:['自由度','Degrees of freedom'],
  position_correction_A:['位置修正 (Å)','Position correction (Å)'],normal_speed_A_fs:['法向速度 (Å/fs)','Normal speed (Å/fs)'],
  extended_total_eV:['含附加能的总能 (eV)','Total with restraints (eV)'],extended_change_eV:['含附加能的能量变化 (eV)','Energy change with restraints (eV)'],
  moment_abs_muB:['磁矩大小 (μB)','Moment magnitude (μB)'],
  frequency_THz:['频率 (THz)','Frequency (THz)'],distance_A_1:['波矢路径 (Å⁻¹)','Wave-vector path (Å⁻¹)'],
  reaction_A:['路径长度 (Å)','Path length (Å)'],delta_eV:['能差 (eV)','Energy difference (eV)'],
  relative_eV:['相对能 (eV)','Relative energy (eV)'],relative_eV_atom:['相对焓 (eV/原子)','Relative H (eV/atom)'],
  temperature_K:['温度 (K)','Temperature (K)'],energy_eV:['能量 (eV)','Energy (eV)'],
  volume_A3:['体积 (Å³)','Volume (Å³)'],volume_A3_atom:['原子体积 (Å³)','Volume/atom (Å³)'],
  pressure_GPa:['压力 (GPa)','Pressure (GPa)'],target_GPa:['目标压力 (GPa)','Target pressure (GPa)'],
  stage:['阶段','Stage'],local_step:['段内步号','Step in stage'],time_fs:['时间 (fs)','Time (fs)'],
  instant_GPa:['瞬时压力 (GPa)','Instantaneous pressure (GPa)'],
  mode:['模式编号','Mode'],iteration:['迭代步','Iteration'],atom:['原子序号','Site'],frame:['帧索引','Frame index'],
  height_A:['高度 (Å)','Height (Å)'],x_A:['方向 1 位移 (Å)','Offset 1 (Å)'],y_A:['方向 2 位移 (Å)','Offset 2 (Å)'],
  strain_pct:['应变 (%)','Strain (%)'],stress_GPa:['应力 (GPa)','Stress (GPa)'],stiffness_GPa:['刚度 (GPa)','Stiffness (GPa)'],
  wavenumber_cm_1:['波数 (cm⁻¹)','Wavenumber (cm⁻¹)'],alpha_V_per_K:['体膨胀系数 (K⁻¹)','Volume expansion (K⁻¹)'],
  MSD_A2:['均方位移 (Å²)','Mean squared displacement (Å²)'],total_per_THz:['总态密度 (THz⁻¹)','Total DOS (THz⁻¹)'],
  zpe_eV:['零点能 (eV)','Zero-point energy (eV)'],free_energy_eV:['自由能 (eV)','Free energy (eV)'],
  Cv_eV_K:['定容热容 (eV/K)','Heat capacity (eV/K)'],entropy_eV_K:['熵 (eV/K)','Entropy (eV/K)']
};
export function columnLabel(key,tr,table){
  if(table?.startsWith('elastic_')){
    if(table==='elastic_stress'&&/^(se_)?(xx|yy|zz|yz|xz|xy)_GPa$/.test(key)){
      const axis=key.split('_').at(-2);
      return (key.startsWith('se_')?tr('应力标准误','Stress standard error'):tr('应力','Stress'))+' '+axis+' (GPa)';
    }
    if(Object.hasOwn(elasticQuantities,key))return tr(...elasticQuantities[key]);
  }
  if(table==='force_errors'&&key==='rms_eV_A')return tr('力分量拟合均方根误差 (eV/Å)','Force component RMSE (eV/Å)');
  if(table==='force_errors'&&key==='force_rms_eV_A')return tr('参考力分量均方根 (eV/Å)','Reference force component RMS (eV/Å)');
  if(table==='site_mapping'&&key==='max_displacement_A')return tr('最大位移 (Å)','Maximum displacement (Å)');
  if(table==='site_mapping'&&key==='nearest_reference_A')return tr('参考位点最近间距 (Å)','Nearest reference spacing (Å)');
  if((table==='force_errors'||table==='site_mapping')&&key==='sample')return tr('外部样本索引','External sample index');
  if(table==='displacement'&&key==='pressure_GPa')return tr(...quantities.target_GPa);
  if(table==='displacement'&&key==='bath_K')return tr('热浴温度 (K)','Bath temperature (K)');
  if(table==='stages'&&key==='mean_P_GPa')return tr('平均瞬时压力 (GPa)','Mean instantaneous pressure (GPa)');
  if(table==='stages'&&key==='mean_K')return tr('平均温度 (K)','Mean temperature (K)');
  if(table==='stages'&&key==='first_step')return tr('起始步','First step');
  if(table==='stages'&&key==='last_step')return tr('结束步','Last step');
  if(table==='stages'&&key==='volume_acceptance')return tr('体积试探接受率','Volume move acceptance');
  const field=mdField(table,key,tr);
  if(field)return field.label+(field.unit?' ('+field.unit+')':'');
  if(table==='barostat_trials'&&key==='accepted')return tr('接受 (1) / 拒绝 (0)','Accepted (1) / rejected (0)');
  const other=/^target_(\d+)_(A|deg|A3|ratio|fraction)$/.exec(key);
  if(other)return '#'+other[1]+' '+columnLabel('target_'+other[2],tr);
  const match=/^(value|target|error)_(A|deg|A3|ratio|fraction)$/.exec(key);
  if(match){
    const label={value:tr('实测值','Value'),target:tr('目标','Target'),error:tr('偏差','Deviation')}[match[1]];
    const unit={A:'Å',A3:'Å³',deg:'°',ratio:'',fraction:tr('分数坐标','fractional')}[match[2]];
    return unit?label+' ('+unit+')':label;
  }
  if(Object.hasOwn(quantities,key))return tr(...quantities[key]);
  return key.replace(/_per_THz$/,' (THz⁻¹)').replace(/_eV_A2$/,' (eV/Å²)').replace(/_eV_A$/,' (eV/Å)')
    .replace(/_J_m2$/,' (J/m²)').replace(/_eV_atom$/,' (eV/atom)').replaceAll('_',' ');
}
const elasticQuantities={
  stress_i:['应力分量 i','Stress component i'],strain_j:['应变分量 j','Strain component j'],
  strain_abs:['应变幅值 (无量纲)','Strain amplitude (dimensionless)'],engineering_strain:['工程应变 (无量纲)','Engineering strain (dimensionless)'],
  slope_GPa:['差分斜率 (GPa)','Difference slope (GPa)'],se_GPa:['斜率标准误 (GPa)','Slope standard error (GPa)'],
  even_residual_GPa:['偶次残差 (GPa)','Even residual (GPa)'],slope_fit_GPa:['拟合斜率 (GPa)','Fitted slope (GPa)'],
  prestress_GPa:['预应力 (GPa)','Prestress (GPa)'],max_spread_GPa:['斜率极差 (GPa)','Slope spread (GPa)'],
  affine_GPa:['仿射项 (GPa)','Affine term (GPa)'],covariance_GPa:['协方差项 (GPa)','Covariance term (GPa)'],
  kinetic_GPa:['动能项 (GPa)','Kinetic term (GPa)'],fluctuation_tangent_GPa:['涨落法切线系数 (GPa)','Fluctuation tangent (GPa)'],
  affine_samples:['仿射样本数','Affine samples'],supported:['通过采样检查','Passed sampling checks']
};
const elasticAxes=['xx','yy','zz','yz','xz','xy'];
export function elasticComponents(key,t,tr){
  if(!['elastic_stress','elastic_slopes','elastic_tangent'].includes(key))return;
  const stress=key==='elastic_stress',i=t.columns.indexOf('stress_i'),j=t.columns.indexOf(stress?'component':'strain_j');
  if(j<0||(!stress&&i<0))return [];
  const options=new Map(),valid=n=>Number.isInteger(n)&&n>=1&&n<=6;
  for(const row of t.rows){
    if(!valid(row[j])||(!stress&&!valid(row[i])))continue;
    const id=stress?String(row[j]):String(row[i])+row[j];
    if(!options.has(id))options.set(id,stress?tr('应变 ','Strain ')+elasticAxes[row[j]-1]:
      'C'+id+' · '+elasticAxes[row[i]-1]+' / '+elasticAxes[row[j]-1]);
  }
  return [...options].sort(([a],[b])=>Number(a)-Number(b));
}
export function xColumn(key,t,metric){
  if(key==='thermal_states'||key==='thermal_response'||key==='elastic_tangent'){
    const T=t.columns.indexOf('T_K'),P=t.columns.indexOf('P_GPa'),first=t.rows[0];
    if(T>=0&&P>=0&&first&&Number.isFinite(first[P])&&t.rows.every(r=>r[T]===first[T])&&
      t.rows.some(r=>Number.isFinite(r[P])&&r[P]!==first[P]))return P;
  }
  if(key==='thermal_slopes'){
    if(['alphaV_K_inv','Cv_eV_K_atom','Cp_eV_K_atom'].includes(metric))return t.columns.indexOf('T_mid_K');
    if(['kappa_GPa_inv','bulk_GPa'].includes(metric))return t.columns.indexOf('P_mid_GPa');
    return -1;
  }
  if((key.startsWith('constraint_')&&key!=='constraint_scan'||['restraints','restraint_forces','rattle'].includes(key))&&t.columns[0]==='frame')return 0;
  if(key==='adsorption'&&t.columns.includes('height_A')&&t.rows.some(r=>r[3]!==t.rows[0][3]))return t.columns.indexOf('height_A');
  const idx=t.columns.indexOf(axes[key]);
  return idx<0?t.columns[0]==='frame'&&t.columns.length>2?1:0:idx;
}
function thermalLabels(states){
  const labels=new Map();
  if(!states)return labels;
  const [id,T,P]=['frame','T_K','P_GPa'].map(k=>states.columns.indexOf(k));
  if(id<0||T<0)return labels;
  for(const r of states.rows)if(Number.isFinite(r[T]))
    labels.set(r[id],r[T]+' K'+(Number.isFinite(r[P])?' · '+r[P]+' GPa':''));
  return labels;
}
// Each grid state can finish both a temperature and a pressure interval.
// Distinguish an orthogonal interval from a gap in the selected direction.
function thermalSlopeLines({columns,rows},{x,y},states){
  if(!states)return [];
  const alongT=columns[x]==='T_mid_K';
  const [id,first,ok]=['frame','first_frame','supported'].map(k=>columns.indexOf(k));
  const [frame,axis,fixed]=['frame',...(alongT?['T_K','P_GPa']:['P_GPa','T_K'])].map(k=>states.columns.indexOf(k));
  if([id,first,ok,frame,axis,fixed].some(i=>i<0))return [];
  const byFrame=new Map(states.rows.map(r=>[r[frame],r])),open=new Map(),curves=[];
  for(const row of rows){
    const a=byFrame.get(row[first]),b=byFrame.get(row[id]);
    if(!a||!b){open.clear();continue;}
    if(a[fixed]!==b[fixed]||a[axis]===b[axis])continue;
    const key=b[fixed];
    if(row[ok]!==1||!Number.isFinite(row[x])||!Number.isFinite(row[y])){open.delete(key);continue;}
    let line=open.get(key);
    if(!line||line.refs.at(-1)!==row[first]){
      if(curves.length>=24*24)break;
      line={x:[],y:[],refs:[],markers:true,label:key==null?'':key+(alongT?' GPa':' K')};
      curves.push(line);open.set(key,line);
    }
    line.x.push(row[x]);line.y.push(row[y]);line.refs.push(row[id]);
  }
  return curves;
}
export function tableLines(t,opt,tr,tables){
  if(opt.table==='thermal_slopes')return thermalSlopeLines(t,opt,tables?.thermal_states);
  const {columns}=t,lines=new Map(),curve=[];
  let rows=t.rows;
  const components=opt.components??elasticComponents(opt.table,t,tr);
  if(components){
    const id=opt.component??components[0]?.[0];
    if(!id||!components.some(([key])=>key===id))return [];
    if(opt.table==='elastic_stress'){
      // Each stress window uses the same unstrained reference for all six strain directions.
      const j=columns.indexOf('component');
      rows=rows.filter(r=>r[j]===Number(id)||(r[j]===0&&r[opt.x]===0));
    }else{
      const i=columns.indexOf('stress_i'),j=columns.indexOf('strain_j');
      rows=rows.filter(r=>r[i]===Number(id[0])&&r[j]===Number(id[1]));
    }
    // Recorded in pairs (-e,+e), not in coordinate order. Only sort the filtered copy.
    rows.sort((a,b)=>a[opt.x]-b[opt.x]);
  }
  const thermal=opt.table==='thermal_blocks'?thermalLabels(tables?.thermal_states):null;
  const converged=opt.table==='lattice'?columns.indexOf('converged'):-1;
  const rejected=new Map(),limit=thermal||components?24*24:converged>=0?64*31:192;
  const target=opt.table==='region_grid'&&columns[opt.y]==='relative_rms_meV_atom'?'worst_energy_frame':
    opt.table==='region_grid'&&columns[opt.y]==='stress_rms_GPa'?'worst_stress_frame':'frame';
  const id=columns.indexOf(target);
  const groups={...studyGroups,barostat_trials:['stage'],magnetic_sites:['frame'],phases:['phase'],ranking:['group'],lattice:['candidate','branch'],eos_curve:['model'],dispersion:['mode'],path:['iteration'],
    pes:['y_A'],adsorption:['v'],qha_samples:['temperature_K'],vibrational_thermo:['frame'],modes:['frame'],vectors:['frame','mode'],
    wave_vectors:['frame','id'],phonon_mesh:['frame','mode'],probes:['component']};
  const separate=opt.table.startsWith('constraint_')?['rule','component']:opt.table==='restraint_forces'?['atom']:null;
  const indices=(separate??(Object.hasOwn(groups,opt.table)?groups[opt.table]:[])).map(k=>k==='cv2'?columns.findIndex(name=>name.startsWith('cv2_')):columns.indexOf(k)).filter(i=>i>=0&&i!==opt.y&&i!==opt.x);
  for(const row of rows){
    if(row===null){lines.clear();continue;}
    const label=indices.filter(i=>row[i]!=null).map(i=>columns[i]==='held_out'?(row[i]?tr('留出组','Holdout'):
      opt.table==='force_errors'?tr('训练组','Training'):tr('对照组','Comparison')):
      columns[i]==='stage'&&opt.table==='barostat_trials'?tr('第 '+row[i]+' 段','Stage '+row[i]):
      columns[i]==='composition_id'?tr('组成 ','Composition ')+row[i]:columns[i]==='group_id'?tr('来源 ','Source ')+row[i]:
      columns[i]==='seed_id'?tr('种子 ','Seed ')+row[i]:columns[i]==='model_index'?tr('势 ','Model ')+row[i]:columns[i]==='T_bin'?tr('温度档 ','Temperature bin ')+row[i]:
      columns[i]==='branch'?(row[i]===1?tr('加压','Loading'):tr('卸压','Unloading')):
      columns[i]==='temperature_K'?fmt(row[i],6)+' K':columns[i]==='T_K'?row[i]+' K':columns[i]==='P_GPa'?row[i]+' GPa':
      columns[i]==='cutoff_A'?fmt(row[i],5)+' Å':columns[i]==='lag_fs'?fmt(row[i],5)+' fs':columns[i]==='y_A'?fmt(row[i],5)+' Å':'#'+(row[i]+(columns[i]==='frame'?1:0))).join(' · ');
    // Key by the exact group values. A rounded display label is not unique.
    const key=indices.map(i=>row[i]).join('|');
    if(row[opt.x]==null||row[opt.y]==null){lines.delete(key);continue;}
    const failed=converged>=0&&row[converged]!==1;
    if(failed)lines.delete(key);
    const dest=failed?rejected:lines;
    if(!dest.has(key)){
      if(curve.length>=limit)continue;
      const line={x:[],y:[],refs:[],markers:!!components||rows.length<60,label:thermal?.get(row[id])??label};
      if(failed){
        line.label+=tr(' · 未收敛',' · Unconverged');
        line.pointsOnly=true;line.hollow=true;line.markers=true;
      }
      dest.set(key,line);curve.push(line);
    }
    const line=dest.get(key);
    line.x.push(row[opt.x]);line.y.push(row[opt.y]);line.refs.push(id<0?null:row[id]);
  }
  return curve;
}
export function mountStudyTables(ui,packet,jump,tables=packet.tables){
  const {tr,el,select,btn,row,ref}=ui,keys=Object.keys(packet.tables).filter(k=>k!=='input_velocities');
  const host=el('div','pw-data');
  if(!keys.length){host.hidden=true;return host;}
  const facts=[],notes=[],reading=ui.win.rdtReading;
  if(tables.constraint_scan)notes.push(tr('每个点关联末帧。相对值只比较已收敛的优化目标，空白表示该点未收敛。','Each point links its last frame. Only converged objectives have relative values.'));
  if(tables.restraints)notes.push(tr('原始能量和力保留模型预测。附加能和附加力单列，变胞优化还包含压力功。','Energy and forces retain model predictions. Restraints are separate. Cell optimization includes pressure work.'));
  if(tables.magnetic_sites)notes.push(tr('磁矩为各原子的绝对值。没有自旋符号，不能相加当作净磁矩。','Site moments are magnitudes without spin signs. Their sum is not a net moment.'));
  if(tables.ranking)notes.push(tr('只在同组中比较。组内按每原子目标值排序，未收敛项不排名。','Compare within groups only. Rankings use per-atom objectives and exclude unconverged runs.'));
  if(tables.lattice){
    notes.push(tr('近邻按距离截断，含周期像。配位变化仅供筛查。','Neighbor counts include periodic images at the selected cutoff. Coordination changes are a screening signal.'));
    const i=tables.lattice.columns.indexOf('converged');
    if(i>=0&&tables.lattice.rows.some(r=>r[i]===0))notes.push(tr('空心点表示未收敛末态，可选中检查结构。','Open circles mark unconverged endpoints. Select a point to inspect its structure.'));
  }
  if(tables.phases)notes.push(tr('相序对应导入顺序。仅比较收敛的完整网格。交点为最低焓曲线的线性估计或采样简并，须在附近加密复算。',
    'Phase numbering follows import order. Only complete, converged grids count. Refine the grid to verify interpolated low-enthalpy crossings or sampled ties.'));
  if(tables.elastic_slopes)notes.push(tr('Cij 表示应力 i 对工程应变 j 的响应。1 至 6 依次为 xx、yy、zz、yz、xz、xy。应变 0.01 代表 1%。',
    'Cij gives the response of stress i to engineering strain j. Indices 1–6 mean xx, yy, zz, yz, xz and xy. A strain of 0.01 means 1%.'));
  if(tables.eos)for(const row of tables.eos.rows.slice(0,2)){
    if(row.length>=6)facts.push('V₀ '+fmt(row[1],6)+' Å³ · B₀ '+fmt(row[3],5)+' GPa · B′ '+fmt(row[4],4)+' · RMSE '+fmt(row[5],4)+' eV');
  }
  if(tables.crossings)facts.push(tr('候选交点 ','Candidate crossings ')+tables.crossings.rows.length);
  if(tables.stiffness)notes.push(tr('顺序为 xx、yy、zz、yz、xz、xy。刚度 B 已做静水压力修正。平均值 1–3 依次为 Voigt、Reuss、Hill。','Order xx, yy, zz, yz, xz, xy. B includes the hydrostatic correction. Averages 1–3 are Voigt, Reuss and Hill.'));
  if(tables.strain)notes.push(tr('负切线是相邻采样的应力降，需缩小间隔核查。','Negative tangents indicate a stress drop between samples. Check with finer steps.'));
  if(tables.dispersion)notes.push(tr('通用分数倒格路径 Γ → (½,0,0) → (½,½,0) → Γ → (½,½,½)。请检查超胞及网格收敛。','Fractional path Γ → (½,0,0) → (½,½,0) → Γ → (½,½,½). Check supercell and mesh convergence.'));
  if(tables.modes)notes.push(tr('负频率代表虚频。热力学仅累加阈值以上正频，按输入晶胞或分子计。','Negative values denote imaginary frequencies. Thermodynamics includes positive modes above the cutoff, per input cell or molecule.'));
  if(tables.review_rank)notes.push(tr('排名按最大逐原子力矢量差从高到低排列。来源按首次出现编号，相同组成和来源共用各自的首个能量零点。缺少匹配参考时误差留空。','Ranked by maximum per-site force disagreement. Sources are numbered in input order. Each composition and source uses its own first configuration as energy zero. Errors need matching labels.'));
  if(tables.review_groups)notes.push(tr('漏报表示主势力误差达到阈值，但分歧没有触发预警。误报表示触发预警而误差低于阈值。留出标记只划分评测数据，无法保证训练时从未见过。','A miss exceeds the primary error limit without an alert. A false alarm raises an alert below the error limit. A held-out group partitions this evaluation. Prior exposure in training is unknown.'));
  if(tables.electronic_dos)notes.push(tr('电子态独立导入。均值要求所有构型覆盖该能量。部分占据、仅有 DOS 或边界缺失时，带隙留空。','Electronic inputs are independent. All snapshots must cover an energy for the mean. Partial occupations, DOS alone or missing edges leave gaps blank.'));
  if(tables.optical_peaks)notes.push(tr('仅比较经典相对谱形。分辨率由原时间序列长度决定，补零仅加密绘图网格。','Compare classical relative spectra only. Duration sets resolution. Padding only refines the plotting grid.'));
  if(tables.qha)notes.push(tr('由内点附近三点拟合自由能极小值，体膨胀系数用相邻温度估计。端点不外推。','Three samples around each interior minimum estimate equilibrium volume. Thermal expansion uses neighboring temperatures without extrapolation.'));
  if(tables.barrier)notes.push(tr('能垒按采样最高点计算。请单独核对端点稳定性和鞍点虚频。','Barriers use the sampled maximum. Confirm endpoint stability and saddle frequencies separately.'));
  if(tables.barostat_trials){
    const {rows}=tables.barostat_trials;
    const accepted=rows.reduce((sum,r)=>sum+r[6],0);
    facts.push(tr('调压试探接受 '+accepted+' / '+rows.length,'Volume trials accepted '+accepted+' / '+rows.length));
    notes.push(tr('仅列出实际调压试探。段内步号从 1 开始，时间从整次计算开始累计。目标压力参与试探，瞬时压力是该步结束时的值。接受表示保留体积变化，压力仍会波动。界面第 1 帧对应 DAT 的 frame 0。accepted 中 1 表示接受，0 表示拒绝。',
      'Only attempted volume changes are listed. Local steps start at 1 and time spans the full run. Target pressure enters the trial. Instantaneous pressure is measured at the end of the step. Accepting a volume change still allows pressure fluctuations. Frame #1 maps to DAT frame 0. In DAT, accepted is 1 for accepted and 0 for rejected.'));
  }
  if(tables.stages)notes.push(tr('均方位移以初始帧为参照，去除均匀晶胞形变。短轨迹不能判定相变。','MSD is relative to frame one, excluding homogeneous cell strain. Short trajectories cannot establish a phase transition.'));
  if(tables.thermal_blocks)notes.push(tr('各温压点独立分块。NPT 体积标准误需至少 4 个完整块，且各块平均体积有变化。空白表示采样不足。',
    'Each state has its own blocks. NPT volume errors require at least four complete blocks with varying mean volumes. A blank indicates insufficient sampling.'));
  if(tables.rejected)facts.push(tr('因原子过近排除的点数 ','Sites excluded due to short contacts ')+tables.rejected.rows.length);
  if(tables.defects||tables.adsorption)notes.push(tr('各点为固定几何构型。化学势不齐时，形成能或吸附能留空。','Fixed geometries. Missing reservoir energies leave formation or adsorption energies blank.'));
  const details=el('details','pw-fold'),which=select('studyTable',keys.map(k=>[k,dataLabel(k,tr)]));
  which.setAttribute('aria-label',tr('结果数据表','Results table'));
  const counter=el('span','pw-sub'),prev=btn('‹','studyPrev',()=>draw(-1)),next=btn('›','studyNext',()=>draw(1));
  prev.setAttribute('aria-label',tr('上一页','Previous page'));next.setAttribute('aria-label',tr('下一页','Next page'));
  const viewport=ref(el('div','pw-tables'),'studyData');
  let start=0;
  function draw(delta=0){
    const {columns,rows}=tables[which.value],id=columns.indexOf('frame'),step=25;
    start=delta?Math.max(0,start+delta*step):0;
    const stop=Math.min(rows.length,start+step),table=el('table'),head=table.createTHead().insertRow();
    for(const k of columns){
      const help=columnLabel(k,tr,which.value);
      const localized=['barostat_trials','displacement','stages'].includes(which.value);
      const label=el('th','',localized?(k==='accepted'?tr('试探','Decision'):help):k.replaceAll('_',' '));
      if(help!==label.textContent){
        if(reading)reading.bind(label,help);else label.title=help;
      }
      label.scope='col';
      head.append(label);
    }
    const body=table.createTBody();
    for(const values of rows.slice(start,stop)){
      const r=body.insertRow();
      values.forEach((v,i)=>{
        const td=r.insertCell();
        const frameIndex=i===id||which.value==='region_grid'&&['worst_stress_frame','worst_energy_frame'].includes(columns[i]);
        if(frameIndex&&Number.isInteger(v)&&packet.rows[v]){
          const b=btn('#'+(v+1),'jumpFrame',()=>jump(v),'pw-link');
          b.title=tr('查看此帧','View frame');td.append(b);
        }else if(which.value==='barostat_trials'&&columns[i]==='accepted'){
          td.textContent=v?tr('接受','Accepted'):tr('拒绝','Rejected');
          td.className=v?'rd-positive':'rd-caution';
        }else td.textContent=v==null?'—':fmt(v,7);
      });
    }
    prev.disabled=!start;next.disabled=stop===rows.length;
    counter.textContent=(rows.length?start+1:0)+'–'+stop+' / '+rows.length;
    viewport.replaceChildren(table);
  }
  const controls=row(which,prev,counter,next);
  details.append(el('summary','',tr('查看数据表','Data tables')));
  if(facts.length)details.append(el('strong','rd-key pw-data-facts',facts.join(' · ')));
  if(notes.length&&reading){
    const title=tr('读表说明','Table guide');
    controls.append(ref(reading.details(title,title,notes.map(text=>({text}))),'tableGuide'));
  }else if(notes.length)details.append(el('p','pw-sub',notes.join(' ')));
  details.append(controls,viewport);
  details.ontoggle=()=>{if(details.open)draw();};which.onchange=()=>draw();
  host.append(details);return host;
}
