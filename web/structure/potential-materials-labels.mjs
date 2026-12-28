// All labels describe the numeric columns actually stored in the offline packet.
export const plotChoices={
  minimaHopping:['escape_attempts.energy_eV_atom','escape_attempts.distinct_count','escape_steps.drift_eV','low_candidates.above_best_eV_atom'],
  pressureHull:['hull_phases.formation_eV_atom','hull_phases.envelope_eV_atom','hull_phases.above_hull_eV_atom'],
  phaseBracket:['pressure_gaps.delta_H_eV_atom','pressure_gaps.volume_gap_A3_atom'],
  coexistenceLine:['coexistence_line.target_GPa','coexistence_line.dP_dT_GPa_K','coexistence_line.volume_gap_A3_atom'],
  defectConvergence:['size_series.relaxed_formation_eV','size_series.frozen_formation_eV','size_series.adjacent_change_eV'],
  vacancyBinding:['binding_pairs.binding_eV','binding_shells.mean_binding_eV','binding_pairs.frozen_binding_eV'],
  wulffShape:['wulff_families.area_fraction','wulff_faces.area_fraction'],
  slipBarrier:['fault_line.gamma_J_m2','fault_line.interlayer_min_A','fault_line.max_force_eV_A']
};
export const studyAxes={
  escape_attempts:'attempt',low_candidates:'rank',escape_steps:'time_fs',hull_phases:'fraction_B',hull_products:'candidate',
  pressure_gaps:'target_GPa',pressure_phases:'target_GPa',pressure_bounds:'model_index',clapeyron_phases:'state_id',
  clapeyron_samples:'state_id',clapeyron_blocks:'block_index',coexistence_line:'target_K',
  size_series:'atoms',binding_pairs:'separation_A',binding_shells:'shortest_A',
  wulff_families:'family_index',wulff_faces:'face_index',wulff_vertices:'corner_index',fault_line:'shift_A'
};
export const studyGroups={
  escape_steps:['attempt'],hull_phases:['fraction_C'],pressure_gaps:['model_index'],pressure_phases:['model_index','phase'],
  clapeyron_phases:['phase'],clapeyron_blocks:['state_id','phase'],cell_relaxations:['system_kind'],
  wulff_vertices:['face_index']
};
export const studyTableNames={
  escape_attempts:['逃逸与再弛豫','Escapes and quenches'],low_candidates:['低能候选','Low-energy candidates'],
  escape_steps:['逐步逃逸轨迹','Escape dynamics'],hull_phases:['形成焓与凸包','Formation enthalpy and hull'],
  hull_products:['分解产物','Decomposition products'],hull_elements:['纯元素参照','Elemental references'],
  hull_missing:['缺失的竞争相','Missing competitors'],hull_relaxation:['候选相弛豫','Candidate relaxation'],
  pressure_gaps:['两相焓差','Phase enthalpy difference'],pressure_phases:['逐相弛豫','Relaxed phases'],
  pressure_bounds:['各势变号区间','Brackets by model'],pressure_overlap:['共同比较区间','Common brackets'],
  clapeyron_phases:['两相独立采样','Independent phase samples'],clapeyron_blocks:['分块均值','Block means'],
  clapeyron_samples:['斜率与停止条件','Slope and stop criteria'],coexistence_line:['共存线估计','Estimated coexistence line'],
  cell_relaxations:['各体系弛豫','Relaxations by system'],size_series:['形成能随尺寸变化','Formation energy by size'],
  binding_pairs:['逐位点结合能','Binding by site'],binding_shells:['各壳层范围','Range by shell'],
  wulff_families:['面族占比','Facet families'],wulff_faces:['有向面与法向','Signed facets and normals'],
  wulff_vertices:['晶形顶点','Shape vertices'],wulff_shape:['晶形汇总','Shape summary'],
  wulff_missing:['未输入面族','Omitted families'],fault_line:['层错能曲线','Fault energy line'],
  fault_peak:['离散峰值与归一','Sampled peak and normalization'],fault_sites:['平移原子','Shifted atoms']
};
export const studyColumnNames={
  frame:['帧','Frame'],candidate:['输入相序号','Input phase'],attempt:['尝试序号','Attempt'],hop_group:['候选组','Candidate group'],
  start_frame:['起始帧索引','Start frame index'],escape_frame:['逃逸末帧索引','Escape end index'],trial_seed:['随机种子','Seed'],
  kick_K:['动能温标 (K)','Kick scale (K)'],fingerprint_rms_A:['距离 RMS (Å)','Distance RMS (Å)'],
  energy_eV_atom:['能量 (eV/原子)','Energy (eV/atom)'],residual_eV_A:['最大残余力 (eV/Å)','Max residual force (eV/Å)'],
  adopted:['选作起点','Adopted'],distinct_count:['累计候选组','Groups found'],visits:['访问次数','Visits'],rank:['排名','Rank'],
  above_best_eV_atom:['高于最低点 (eV/原子)','Above minimum (eV/atom)'],potential_eV:['势能 (eV)','Potential energy (eV)'],
  drift_eV:['总能漂移 (eV)','Total energy drift (eV)'],time_fs:['时间 (fs)','Time (fs)'],temperature_K:['温度 (K)','Temperature (K)'],
  step:['步','Step'],energy_eV:['能量 (eV)','Energy (eV)'],volume_A3:['体积 (Å³)','Volume (Å³)'],
  atoms:['原子数','Atoms'],fraction_B:['B 原子分数','Atomic fraction B'],fraction_C:['C 原子分数','Atomic fraction C'],
  enthalpy_eV_atom:['焓 (eV/原子)','Enthalpy (eV/atom)'],formation_eV_atom:['形成焓 (eV/原子)','ΔHf (eV/atom)'],
  envelope_eV_atom:['包络形成焓 (eV/原子)','Hull ΔHf (eV/atom)'],above_hull_eV_atom:['高于凸包 (eV/原子)','Above hull (eV/atom)'],
  on_hull:['落在凸包上','On hull'],converged:['已收敛','Converged'],product:['产物相序号','Product phase'],
  product_frame:['产物帧索引','Product frame index'],atom_fraction:['产物原子占比','Product atomic share'],
  cells_per_input:['每输入胞产物胞数','Product cells per input cell'],element_index:['元素序号','Element index'],
  atomic_number:['原子序数','Atomic number'],mu_eV_atom:['参照 μ (eV/原子)','Reference μ (eV/atom)'],
  missing_kind:['缺相类别','Missing class'],count_A:['A 计数','A count'],count_B:['B 计数','B count'],count_C:['C 计数','C count'],
  required:['所需相数','Needed'],available:['已收敛相数','Available'],target_GPa:['外压 (GPa)','External pressure (GPa)'],
  stress_residual_GPa:['应力残差 (GPa)','Stress residual (GPa)'],partner_frame:['B 相帧索引','Phase B frame index'],
  model_index:['势序号','Model index'],phase:['相序号','Phase index'],delta_H_eV_atom:['B−A 焓差 (eV/原子)','ΔH B−A (eV/atom)'],
  volume_gap_A3_atom:['B−A 体积差 (Å³/原子)','ΔV B−A (Å³/atom)'],gap_sign:['焓差符号','Sign of ΔH'],
  refinement:['补点轮次','Refinement'],upper_frame:['上界帧索引','Upper frame index'],lower_GPa:['下界 (GPa)','Lower (GPa)'],
  upper_GPa:['上界 (GPa)','Upper (GPa)'],width_GPa:['宽度 (GPa)','Width (GPa)'],lower_sign:['下界符号','Lower sign'],
  lower_gap_eV_atom:['下界 ΔH (eV/原子)','Lower ΔH (eV/atom)'],upper_gap_eV_atom:['上界 ΔH (eV/原子)','Upper ΔH (eV/atom)'],
  refinements:['补点次数','Refinements'],near_ties:['近简并点数','Near ties'],width_met:['达到目标宽度','Width met'],
  target_K:['设定温度 (K)','Target (K)'],T_K:['温度 (K)','Temperature (K)'],state_id:['状态点','State'],
  mean_pressure_GPa:['平均内压 (GPa)','Mean pressure (GPa)'],production_steps:['统计步数','Production steps'],
  volume_trials:['体积试探','Volume trials'],accepted_moves:['接受次数','Accepted moves'],v_A3_atom:['体积 (Å³/原子)','Volume (Å³/atom)'],
  h_se_eV_atom:['焓标准误 (eV/原子)','H SE (eV/atom)'],v_se_A3_atom:['体积标准误 (Å³/原子)','V SE (Å³/atom)'],
  blocks:['完整块数','Full blocks'],block_index:['块序号','Block index'],resolved:['通过采样检查','Sampling checks passed'],
  line_stage:['阶段 0 起点 1 预测 2 校正','Stage 0 anchor 1 predict 2 correct'],line_stop:['停止原因编号','Stop code'],
  gap_se_A3_atom:['体积差标准误 (Å³/原子)','ΔV SE (Å³/atom)'],dP_dT_GPa_K:['斜率 (GPa/K)','Slope (GPa/K)'],
  slope_se_GPa_K:['斜率标准误 (GPa/K)','Slope SE (GPa/K)'],predicted_GPa:['预测 (GPa)','Prediction (GPa)'],
  correction_GPa:['校正量 (GPa)','Correction (GPa)'],initial_frame:['初态索引','Initial index'],cell_index:['超胞序号','Cell index'],
  system_kind:['体系编号','System code'],vacancy_row:['空位行号','Vacancy row'],initial_eV:['初态能量 (eV)','Initial energy (eV)'],
  relaxation_eV:['弛豫能差 (eV)','Relaxation ΔE (eV)'],max_drift_A:['最大净位移 (Å)','Max site shift (Å)'],
  site_retained:['位移未超限','Within drift limit'],pristine_frame:['完整胞帧索引','Pristine frame index'],
  na:['a 倍数','a repeat'],nb:['b 倍数','b repeat'],nc:['c 倍数','c repeat'],periodic_spacing_A:['最短像间距 (Å)','Image spacing (Å)'],
  mu_removed_eV:['移出 μ (eV)','Removed μ (eV)'],mu_added_eV:['加入 μ (eV)','Added μ (eV)'],
  frozen_formation_eV:['原位形成能 (eV)','Frozen formation (eV)'],relaxed_formation_eV:['弛豫形成能 (eV)','Relaxed formation (eV)'],
  adjacent_change_eV:['相邻绝对差 (eV)','Adjacent |ΔE| (eV)'],within_tolerance:['落入容差','In tolerance'],usable:['可用','Usable'],
  doped_frame:['单掺帧索引','Doped frame index'],vacancy_frame:['单空位帧索引','Vacancy frame index'],
  shell_index:['壳层','Shell'],separation_A:['周期距离 (Å)','Separation (Å)'],frozen_binding_eV:['原位结合能 (eV)','Frozen binding (eV)'],
  binding_eV:['结合能 (eV)','Binding energy (eV)'],shortest_A:['最短距离 (Å)','Minimum (Å)'],longest_A:['最远距离 (Å)','Maximum (Å)'],
  tested_sites:['计算位点数','Tested sites'],usable_sites:['可用位点数','Usable sites'],lowest_eV:['最小值 (eV)','Minimum (eV)'],
  mean_binding_eV:['平均结合能 (eV)','Mean binding (eV)'],highest_eV:['最大值 (eV)','Maximum (eV)'],favored_site:['最高结合能行号','Best binding row'],
  family_index:['面族','Family'],face_index:['有向面','Signed face'],surface_J_m2:['表面能 (J/m²)','Surface energy (J/m²)'],
  active_faces:['外露面数','Exposed facets'],signed_faces:['输入面数','Signed planes'],area_fraction:['面积分数','Area fraction'],
  corner_index:['顶点序号','Vertex'],x_scaled:['相对 x','Scaled x'],y_scaled:['相对 y','Scaled y'],z_scaled:['相对 z','Scaled z'],
  area_scaled:['相对面积','Scaled area'],volume_scaled:['相对体积','Scaled volume'],weighted_gamma_J_m2:['面积加权 γ (J/m²)','Area-weighted γ (J/m²)'],
  missing_families:['缺少面族数','Missing families'],shift_fraction:['位移系数','Shift fraction'],shift_A:['位移 (Å)','Shift (Å)'],
  excess_eV:['能量差 (eV)','Excess energy (eV)'],gamma_J_m2:['层错能 (J/m²)','Fault energy (J/m²)'],
  interlayer_min_A:['跨层最近距离 (Å)','Cross-layer minimum (Å)'],max_force_eV_A:['最大力 (eV/Å)','Maximum force (eV/Å)'],
  fault_area_A2:['切面面积 (Å²)','Cut area (Å²)'],spacing_A:['层面周期 (Å)','Plane spacing (Å)'],
  interfaces:['界面数','Interfaces'],moved_sites:['移动位点数','Shifted sites'],peak_shift_A:['峰位置 (Å)','Peak shift (Å)'],
  sampled_peak_J_m2:['离散峰 (J/m²)','Sampled peak (J/m²)'],sampled_min_J_m2:['离散谷 (J/m²)','Sampled minimum (J/m²)'],
  closure_J_m2:['闭合差 (J/m²)','Closure (J/m²)'],atom:['原子行号','Atom row'],shifted:['随动','Shifted']
};
export const warningText={
  matUnconverged:['部分弛豫未收敛。末帧保留，相关比较留空。','Some relaxations failed to converge. Their final frames remain, with affected comparisons left blank.'],
  matIsotropic:['只调体积，晶胞形状受限。请检查偏应力。','Cell shape was held fixed. Check the deviatoric stress.'],
  matCandidates:['低能候选受种子和逃逸长度限制。按元素对的距离排序可能合并镜像异构体。','Candidates depend on the seed and escape duration. Sorted pair distances may merge mirror isomers.'],
  matFiniteHull:['0 K 静态凸包仅含给定的收敛相。缺相类别 1 纯元素，2 二元子系，3 指定化学式，4 未收敛。','The static 0 K hull uses the converged inputs. Missing classes are 1 element, 2 binary subsystem, 3 requested formula and 4 unconverged.'],
  matNoEndmembers:['纯元素参照不足。请补齐并收敛各端元再做分解。','Supply converged elemental endpoints before computing decomposition.'],
  matMissingPhases:['缺失竞争相可能改变分解产物。请查看缺相表并补算。','Omitted competitors can alter decomposition. Review the missing-phase table.'],
  matPhaseIdentity:['按输入顺序比较两相。请核实优化后仍为不同相，并检查高压适用范围。','Phases follow input order. Verify that relaxations remain distinct and check model validity under pressure.'],
  matPressureGap:['未收敛点切断区间。先复核这些点，再继续缩小范围。','Unconverged points break the bracket. Recheck these points first.'],
  matNearTie:['近简并点没有明确符号。用两侧符号已知的点定界。','Near ties have ambiguous signs. Bounds use strict signs on either side.'],
  matBracketWide:['部分区间宽于目标。请增加轮次或检查近简并阈值。','Some intervals remain wider than requested. Increase rounds or check the tie tolerance.'],
  matNoBracket:['至少一个势没有可靠的变号区间。','At least one model has no resolved sign change.'],
  matNoOverlap:['各势在此网格上没有相序一致的共同区间。','No shared interval with matching phase order was found on this grid.'],
  matAnchor:['共存起点须独立核实。请检查相态、步长及反向路线。停止码 1 体积差小，2 无接受，3 误差过大，4 反号。若下一步压力越界则保留上一个有效点。','The anchor requires independent verification. Check phase identity, increments and reverse path. Stop codes are 1 small ΔV, 2 no acceptance, 3 uncertainty and 4 reversal. Keep the last valid point if the next pressure is out of range.'],
  matShortLine:['短轨迹或相关性过强，路线与分块误差仅供试算。请延长平衡和统计。','Short or correlated runs give provisional lines and block errors. Extend equilibration and sampling.'],
  matSizeBias:['两相原子数不同，需检查有限尺寸与质心自由度的影响。','Unequal atom counts. Check finite-size and center-of-mass effects.'],
  matVolumeFloor:['体积差低于下限，停止推进。','Volume contrast below the limit. Integration stopped.'],
  matNoVolumeMove:['生产段有相未接受体积试探，停止推进。','A phase accepted no production volume moves. Integration stopped.'],
  matVolumeError:['体积差未超过两倍分块标准误，停止推进。','Volume contrast does not exceed twice the block SE. Integration stopped.'],
  matVolumeSign:['两相体积差反号，停止推进。','Volume contrast changed sign. Integration stopped.'],
  matPressureLimit:['下一步压力超出 ±1000 GPa，停止推进。','Next pressure outside ±1000 GPa. Integration stopped.'],
  matFiniteCell:['固定晶胞和统一化学势下的中性缺陷。相邻差小不能证明达到稀释极限。体系 1 完整，2 单掺，3 单空位。','Neutral defects at fixed cell and common reservoirs. A small adjacent change does not establish the dilute limit. Systems 1 pristine, 2 doped, 3 vacancy.'],
  matDrift:['位点漂移超限，相应弛豫比较留空。请检查重构或换位。','Site drift exceeded the limit. Check for reconstruction or exchange before comparing relaxed energies.'],
  matMuMissing:['最大完整超胞不可用，无法确定共用化学势。','The largest pristine cell cannot supply a shared chemical potential.'],
  matShells:['结合能为正表示吸引。等距位点未必对称等价。体系 1 完整，2 单掺，3 单空位，4 成对。','Positive binding indicates attraction. Equal distances need not be symmetry-related. Systems 1 pristine, 2 doped, 3 vacancy, 4 pair.'],
  matFewerShells:['可用壳层少于请求数，请扩大超胞。','Fewer shells than requested. Use a larger supercell.'],
  matSurfaceInputs:['晶形使用给定的表面能。模型单点只记录参考晶胞。','Shape uses supplied surface energies. The model single point records the reference cell only.'],
  matNoEnvironment:['未指定环境，请确认各面的介质、温度和终止条件一致。','Environment unspecified. Check medium, temperature and terminations across facets.'],
  matMissingPlanes:['核对清单有缺失方向。补齐后晶形可能改变。','Some requested orientations are missing and may change the shape.'],
  matDoubleFault:['三轴周期形成两个相反的界面，曲线取平均。刚性滑移的离散峰值取决于网格。','Full periodicity creates two opposite interfaces. The curve is their average. Rigid-shift peaks depend on the grid.'],
  matSingleFault:['薄片按一个界面归一。请复核表面和厚度影响并加密位移网格。','Slab normalization uses one fault. Check free-surface and thickness effects and refine the grid.'],
  matThinFault:['两切面比模型截断距离更近，界面可能相互作用。请沿法向扩胞。','The cuts are closer than the model cutoff. Increase thickness to reduce interactions.'],
  matLowerFault:['滑移后有点低于起始能量。请核对初态及层间位置。','Some shifts lowered the energy. Check the reference and the layer cut.'],
  matSlipClosure:['整晶格平移后曲线未闭合，请检查周期边界及模型误差。','The full lattice translation did not close. Check periodicity and model errors.']
};
export const researchNotes=warningText;
export const noticeTitles={
  matUnconverged:['部分弛豫未收敛','Some relaxations did not converge'],
  matIsotropic:['只调体积','Volume-only relaxation'],
  matCandidates:['仅列已找到的低能候选','Low-energy candidates found in this search'],
  matFiniteHull:['静态凸包限于已给相','Static hull of supplied phases'],
  matNoEndmembers:['缺少纯元素参照','Missing elemental references'],
  matMissingPhases:['竞争相不全','Incomplete set of competing phases'],
  matPhaseIdentity:['复核两相身份和适用压力','Verify phases and model pressure range'],
  matPressureGap:['未收敛点切断区间','Unconverged points interrupt the interval'],
  matNearTie:['两相接近简并','Phases nearly degenerate'],
  matBracketWide:['区间尚宽于目标','Brackets wider than requested'],
  matNoBracket:['部分势未能定界','Some models have no resolved bracket'],
  matNoOverlap:['没有同相序的共同区间','No common interval with matching phase order'],
  matAnchor:['共存起点须独立核实','Verify the coexistence anchor independently'],
  matShortLine:['采样统计待复核','Sampling statistics are provisional'],
  matSizeBias:['两相原子数不等','Different phase atom counts'],
  matVolumeFloor:['体积差过小，停止推进','Stopped at low volume contrast'],
  matNoVolumeMove:['体积试探未接受','No accepted volume moves'],
  matVolumeError:['体积差未超过统计误差','Volume contrast within sampling uncertainty'],
  matVolumeSign:['体积差反号','Volume contrast changed sign'],
  matPressureLimit:['压力超出推进范围','Pressure limit reached'],
  matFiniteCell:['中性缺陷与有限尺寸效应','Neutral defects and finite-size effects'],
  matDrift:['缺陷位点漂移超限','Site drift exceeds the limit'],
  matMuMissing:['无法求共用化学势','Common chemical potential unavailable'],
  matShells:['结合能为正表示吸引','Positive binding indicates attraction'],
  matFewerShells:['可用距离壳层不足','Too few distance shells'],
  matSurfaceInputs:['晶形来自输入面能','Shape from supplied surface energies'],
  matNoEnvironment:['未注明表面环境','Surface environment unspecified'],
  matMissingPlanes:['核对清单缺少面族','Missing families on the checklist'],
  matDoubleFault:['两个周期界面的平均值','Average over two periodic faults'],
  matSingleFault:['薄片按一个界面归一','Slab with one fault'],
  matThinFault:['两个界面可能相互作用','Possible interaction between faults'],
  matLowerFault:['滑移降低了能量','A shift lowered the energy'],
  matSlipClosure:['整周期滑移未闭合','Mismatch after a lattice translation']
};
export const contextNotes=['matCandidates','matFiniteHull','matAnchor','matFiniteCell','matShells',
  'matSurfaceInputs','matDoubleFault','matSingleFault'];
const short=x=>Number(Number(x).toPrecision(5));
function missingLabel(r,elements,tr){
  const counts=r.slice(2,2+elements.length);
  if(r[1]===4)return '#'+(r[0]+1)+' '+tr('未收敛','unconverged');
  if(r[1]===2)return elements.filter((e,i)=>counts[i]).join('–')+' '+tr('子系','subsystem');
  const formula=elements.map((e,i)=>!counts[i]?'':e+(counts[i]>1?counts[i]:'')).join('');
  return formula+(r[5]>1?' × '+(r[5]-r[6]):'');
}
export function materialsFacts(packet,index,tr,add){
  const t=packet.tables,s=packet.settings;
  const rows=name=>t[name]?.rows??[];
  if(t.low_candidates){
    const a=rows('low_candidates');
    add(tr('低能候选','Low-energy groups'),a.length);
    add(tr('最低候选能量','Lowest candidate'),a[0]?.[4],tr('eV/原子','eV/atom'));
    add(tr('已尝试逃逸','Escapes attempted'),Math.max(0,rows('escape_attempts').length-1));
  }
  if(t.hull_phases){
    const names=Array.isArray(s.hullElements)?s.hullElements.filter(e=>typeof e==='string'&&/^[A-Z][a-z]?$/.test(e)):[];
    if(names.length)add(tr('元素顺序','Element order'),names.join(' · '));
    const a=rows('hull_phases'),selected=a.find(r=>r[0]===index);
    if(a.some(r=>r[8]!=null))add(tr('凸包上的相','On hull'),a.filter(r=>r[8]===1).length+' / '+a.length);
    add(tr('高于凸包','Above hull'),selected?.[7],tr('eV/原子','eV/atom'));
    const missing=rows('hull_missing');
    if(missing.length&&names.length){
      const list=missing.slice(0,4).map(r=>missingLabel(r,names,tr));
      add(tr('待补或复算','Missing or unresolved'),list.join(' · ')+(missing.length>4?' …':''));
    }else add(tr('待核对项','Missing checks'),missing.length);
    const parts=rows('hull_products').filter(r=>r[0]===index);
    if(parts.length)add(tr('分解产物及原子分数','Products by atomic fraction'),parts.map(r=>'#'+r[2]+' × '+short(r[4])).join(' + '));
  }
  if(t.pressure_gaps){
    const a=rows('pressure_bounds'),common=rows('pressure_overlap');
    const ranges=b=>b.slice(0,3).map(r=>short(r[0])+' – '+short(r[1])).join(' · ')+(b.length>3?' …':'');
    for(const [i,m] of (packet.models??[]).entries()){
      const b=a.filter(r=>r[2]===i+1).map(r=>r.slice(3,5));
      add('#'+(i+1)+' '+m.name,b.length?ranges(b):tr('未定界','No bracket'),b.length?'GPa':'');
    }
    add(tr('共同区间','Overlap'),common.length?ranges(common.map(r=>r.slice(1,3))):tr('无','None'),common.length?'GPa':'');
  }
  if(t.coexistence_line){
    const a=rows('coexistence_line');
    add(tr('已推进步数','Intervals completed'),Math.max(0,a.length-1));
    add(tr('末点温度','Final temperature'),a.at(-1)?.[3],'K');
    add(tr('末点压力','Final pressure'),a.at(-1)?.[4],'GPa');
    if(a.some(r=>r[11]===0))add(tr('采样状态','Sampling'),tr('待复核','Provisional'));
  }
  if(t.size_series){
    const a=rows('size_series'),last=a.at(-1);
    add(tr('可用尺寸','Usable cells'),a.filter(r=>r[14]===1).length+' / '+a.length);
    add(tr('最大胞形成能','Largest-cell formation'),last?.[11],'eV');
    add(tr('末次相邻差','Last adjacent change'),last?.[12],'eV');
  }
  if(t.binding_pairs){
    const a=rows('binding_pairs').filter(r=>r[9]===1);
    add(tr('可用位点','Usable sites'),a.length+' / '+rows('binding_pairs').length);
    add(tr('距离壳层','Distance shells'),rows('binding_shells').length);
    if(a.length)add(tr('最高结合能','Highest binding'),a.reduce((max,r)=>Math.max(max,r[8]),-Infinity),'eV');
  }
  if(t.wulff_shape){
    const a=rows('wulff_shape')[0];
    add(tr('外露晶面','Exposed facets'),a?.[1]);
    add(tr('面积加权 γ','Area-weighted γ'),a?.[4],'J/m²');
    add(tr('待补面族','Missing families'),a?.[5]);
  }
  if(t.fault_peak){
    const a=rows('fault_peak')[0];
    add(tr('离散峰值','Sampled peak'),a?.[12],'J/m²');
    add(tr('峰位置','Peak shift'),a?.[11],'Å');
    add(tr('界面数','Interfaces'),a?.[9]);
    add(tr('闭合差','Closure error'),a?.[14],'J/m²');
  }
}
