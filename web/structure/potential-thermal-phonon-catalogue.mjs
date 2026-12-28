// Field keys are scoped to the task. Explanations include the convention
// needed to interpret the exported numeric tables without local model files.
const field=(key,zh,en,value,min,max,step=1,extra={})=>({key,label:[zh,en],value,min,max,step,...extra});
const select=(key,zh,en,value,options,extra={})=>({key,label:[zh,en],value,options,...extra});
const text=(key,zh,en,value='',extra={})=>({key,label:[zh,en],value,...extra});
const more={more:true};
const segment=[
  field('segment','轨迹段（从 1 开始）','Trajectory segment (from 1)',1,1,30000),
  field('skip','忽略开头帧数','Frames to discard',0,0,29999),
  field('take','分析帧数（0 为余下全部）','Frames to use (0 for remaining)',0,0,30000,1,more)
];
const windowField=select('window','窗函数','Window','hann',[
  ['hann','汉宁窗','Hann'],['rect','矩形窗','Rectangular']
],more);
const dtRef=field('displacement','谐波差分位移 (Å)','Harmonic displacement (Å)',.01,.001,.08,.001,more);
const branch=field('branch','模态序号（0 为最高频）','Mode number (0 for highest)',0,0,192,1,
  {help:['按频率从低到高排列，从 1 开始，含平移模态。','One-based order by frequency, including translations.']});
const qNodes=text('nodes','倒空间路径（每行一个分数坐标）','Reciprocal nodes (one fractional point per line)',
  '0 0 0\n0.5 0 0.5\n0.5 0.5 0.5\n0 0 0',{lines:4});
const intervals=field('intervals','每段区间数','Intervals per segment',8,1,100,1,more);
const repeats=text('repeatGrid','参考晶胞的三轴重复数','Reference repeats along each axis','1 1 1',
  {...more,help:['如 2 2 2 会将参考晶胞各轴减半并核对平移关系。路径用缩小后的基矢。','For 2 2 2 each axis is halved and the translations are verified. Nodes use the reduced basis.']});
const fitFields=[repeats,qNodes,intervals,
  field('holdout','留出末段 (%)','Final block held out (%)',20,5,50),
  field('ridge','相对岭参数','Relative ridge parameter',0,0,1,.0001,more)];
const temp=field('temperature','温度 (K)','Temperature (K)',300,0,5000,.1);
const modeStep=field('modeStep','模态最大分量位移 (Å)','Largest mode displacement component (Å)',.025,.003,.1,.001,
  {...more,help:['将位移减半复验高阶导数。','Repeat with half the displacement to test higher derivatives.']});
const linewidth=field('broadening','洛伦兹半宽 (THz)','Lorentzian half width (THz)',.2,.001,5,.001);
const anchor=['势只为当前结构记录一次单点，不参与导入结果。','The model records one reference point only. It does not enter the imported analysis.'];
const external=(title,hint,fields,help)=>({group:'vibration',extra:'data',title,hint,fields,dataHelp:help.map((x,i)=>x+' '+anchor[i])});
const packet=(title,hint,fields,recompute=false)=>({group:'vibration',extra:'packet',title,hint,fields:[...segment,...fields],recompute});
const local=(title,hint,fields)=>({group:'vibration',title,hint,fields});
export const catalogue={
  vacf:packet(['速度自相关与振动态密度','Velocity correlation and VDOS'],
    ['建议先恒温平衡，再选定容 NVE 等间隔段。速度按质量加权并减去时均值，单边谱积分为 1。投影沿用总谱分母，无红外或拉曼权重。',
     'Equilibrate first, then select a uniformly sampled NVE block. Mass-weighted, mean-subtracted velocities. Total area is one, including both endpoint bins. No optical weights.'],
    [text('element','元素（留空为全部）','Element (empty for all)'),
      text('selection','原子行号（从 1 开始，空格分隔）','Atom numbers (from 1, space separated)','',more),
      select('direction','投影方向','Projection','all',[['all','全部','All'],...['x','y','z'].map(k=>[k,k,k])]),
      text('removeDrift','每帧移除质心速度','Remove center-of-mass velocity per frame',true,more),windowField]),
  dynamicStructure:packet(['动态结构因子与电流谱','Dynamic structure and current spectra'],
    ['每行一个超胞倒格整数点，排除原点。扣除静态均值，按原子总数归一。横向为两分量之和，交叉项为单份实部。',
     'One nonzero integer reciprocal point of the supercell per line. Mean removed, per site, two transverse components summed. Cross terms report one real part.'],
    [text('hkl','波矢 h k l','Wave vectors h k l','1 0 0\n1 1 0\n1 1 1',{lines:3}),
      text('pairA','元素对 A（可选）','Element A (optional)','',more),
      text('pairB','元素对 B（可选）','Element B (optional)','',more),windowField,
      text('overlay','用原势重算初始结构的谐波频率','Recompute harmonic reference with original weights',false),
      ...[dtRef,repeats].map(x=>({...x,when:v=>v.overlay===true}))]),
  modePower:packet(['模态谱与阻尼','Mode spectrum and damping'],
    ['原势重算初始超胞 Γ 振型。叠加简并子空间速度功率，拟合单个阻尼振子。Γ 是速度项系数，振幅寿命为 2/Γ。失配时保留原谱。',
     'Recompute supercell Γ modes with the original weights. Sum velocity power in the degenerate subspace. Fit a single oscillator with damping Γ and amplitude lifetime 2/Γ.'],
    [branch,field('halfWidth','拟合半窗 (THz)','Fit half range (THz)',4,.05,200,.05),
      field('degeneracy','简并容差 (THz)','Degeneracy tolerance (THz)',.02,0,1,.001,more),
      field('blocks','连续分块数','Contiguous blocks',3,2,10,1,more),dtRef,windowField],true),
  dhoFit:external(['外部谱拟合','Fit an imported spectrum'],
    ['单个阻尼谐振子，无背景项。频率 f₀ 为自然频率，Γ 为角频率阻尼，振幅寿命 2/Γ。过阻尼、失配或分辨率不足时不报寿命。',
     'Single damped oscillator without a baseline. Natural frequency f₀, angular damping Γ. Amplitude lifetime 2/Γ is withheld for poor, unresolved or overdamped fits.'],
    [select('axisUnit','横轴单位','Horizontal units','THz',[['THz','THz','THz'],['meV','meV','meV'],['radps','rad/ps','rad/ps']]),
      select('observable','观测量','Observable','position',[['position','位移或密度','Position or density'],['velocity','速度或电流','Velocity or current']]),
      field('low','起点（原单位）','Lower bound (input units)',0,0,1e6,.01),
      field('high','终点（0 为末点）','Upper bound (0 for last)',0,0,1e6,.01),
      field('resolution','真实分辨率（0 用最大点距）','Resolution (0 for largest bin spacing)',0,0,1e6,.001,more)],
    ['两列非负数，用空格或逗号分隔。频率递增，至少 8 行。# 为注释。若补零请填写实际分辨率。',
     'Two nonnegative columns, frequency and intensity, separated by spaces or commas. Ascending frequency, at least 8 points. # for comments. Supply actual resolution if padded.']),
  effectivePhonons:packet(['温度有效力常数','Effective force constants'],
    ['同温定容轨迹相对初始结构拟合二阶力常数。使用空间群与声学和则，末段留出。按最近镜像插值，需复查超胞尺寸。无长波极性修正。',
     'Fit second-order constants at fixed cell and temperature relative to the initial sites. Apply symmetry and acoustic constraints. Validate the last block. Check image range. No polar correction.'],
    fitFields),
  tdepFit:external(['TDEP 轨迹力匹配','TDEP trajectory force matching'],
    ['当前结构须为与轨迹同序的参考超胞。拟合二阶有效势，末段检验。短程插值不含极性修正。',
     'Use the matching reference supercell in trajectory order. Effective harmonic fit with a final test block. Shortest-image interpolation without polar correction.'],
    fitFields,['依次拼接 infile.meta 的原子数、帧数、帧距 fs、温度 K（各一行），infile.positions 分数坐标和 infile.forces 笛卡尔力 eV/Å。各表每帧每原子一行三列。',
      'Concatenate four infile.meta lines (atoms, frames, spacing in fs, K), then infile.positions (fractional) and infile.forces (Cartesian eV/Å). One triple per site per frame.']),
  tdepBands:external(['TDEP 力常数色散','TDEP force-constant bands'],
    ['当前原胞与文件的晶格和原子顺序须相同。使用文件中的平移矢量，温度仅作标记，不含极性修正。',
     'Use the primitive cell and site order of the input. Explicit lattice images. Temperature is a label. No polar correction.'],
    [temp,qNodes,intervals],['导入 TDEP 无极性二阶 infile.forceconstant（eV/Å²）。','Import a nonpolar TDEP infile.forceconstant (eV/Å²).']),
  anharmonicity:packet(['非谐性与位点贡献','Anharmonicity by site'],
    ['原势对初始平衡结构求二阶导数。σᴬ 为残余力与真实力的平方和之比再开方。扩散、参考未弛豫或相变会使解释失效。',
     'Differentiate the original potential at the initial equilibrium sites. σᴬ is the square root of the residual-to-total squared force ratio. Check diffusion, relaxation and phase changes.'],
    [dtRef],true),
  selfConsistent:local(['自洽声子与随机变分','Self-consistent phonons and stochastic variation'],
    ['固定质心与晶胞，固定超胞 Γ 谐波基，求所有内部模态的对角自洽解。结果是辅助频率，不能当自由能曲率、谱峰或稳定性证明。请变更超胞和抽样数复验。',
     'Fixed centroids, cell and supercell Γ eigenbasis. Solve all diagonal internal modes. Auxiliary frequencies alone do not establish curvature, spectral peaks or stability. Vary cell and sample count.'],
    [select('approach','方法','Method','scph',[['scph','四阶对角 SCPH','Quartic diagonal SCPH'],['stochastic','对角随机自洽谐波变分','Diagonal stochastic SCHA']]),
      temp,select('statistics','统计','Statistics','quantum',[['quantum','量子谐振子','Quantum harmonic'],['classical','经典','Classical']]),
      field('pairs','每次正反抽样对数','Antithetic pairs per iteration',24,4,2048,1,{when:v=>v.approach==='stochastic'}),
      field('seed','随机种子','Random seed',1731,0,2147483647,1,{...more,when:v=>v.approach==='stochastic'}),
      {...modeStep,when:v=>v.approach==='scph'},dtRef,
      field('startTHz','软模初值 (THz)','Soft-mode start (THz)',2,.1,100,.1,more),
      field('iterations','迭代上限','Iteration limit',20,1,200,1,more),
      field('mixing','混合因子','Mixing fraction',.4,.01,1,.01,more),
      field('tolerance','相对容差','Relative tolerance',.02,.0001,.25,.0001,more)]),
  modeScattering:local(['模态三阶与四阶耦合','Cubic and quartic modal couplings'],
    ['当前超胞 Γ 基中用位移求目标支与所有内部模态的三阶和四阶环项。列出三声子通道及展宽敏感性。有限胞不报体材料寿命。',
     'Displace supercell Γ modes for cubic channels and the quartic loop of one branch. Check broadening sensitivity. A finite cell gives no bulk lifetime.'],
    [temp,branch,linewidth,dtRef,modeStep]),
  tdepScattering:external(['TDEP 三声子自能','TDEP three-phonon self-energy'],
    ['同温原胞的二、三阶力常数。量子占据，计算选定支的在壳泡图和展宽敏感性。请变更网格复验。动态频移单列，不叠加到有效频率。相对弛豫时间只代表固定热容和群速度的敏感性。',
     'Matched cell, temperature and second/third orders. On-shell quantum bubble for one branch. Vary mesh and width. Keep shifts separate from fitted frequencies. Relative RTA assumes fixed heat capacity and group velocity.'],
    [temp,text('targetQ','目标波矢（倒格分数坐标）','Target q (reciprocal fractions)','0 0 0'),branch,
      field('mesh','每轴 Γ 中心网格','Γ-centered divisions per axis',4,2,20),linewidth,
      field('tripletCutoff','三体截断 (Å，0 为全部)','Triplet cutoff (Å, 0 for all)',0,0,1000,.01,more)],
    ['TDEP 非极性 infile.forceconstant（eV/Å²）后另起一行，拼接 infile.forceconstant_thirdorder（eV/Å³）。使用配套原胞原始顺序。',
     'Concatenate nonpolar TDEP infile.forceconstant (eV/Å²) and infile.forceconstant_thirdorder (eV/Å³), separated by a newline. Use the original primitive-cell order.'])
};
for(const spec of Object.values(catalogue)){
  if(spec.extra==='packet')spec.requiresModel=()=>spec.recompute;
}
catalogue.dynamicStructure.requiresModel=v=>v.overlay===true;

export const warningText={
  phonon_sampling:['随机抽样标准误超过容差，请增加抽样对数。','Sampling error exceeds tolerance. Increase the pair count.'],
  phonon_centroid:['固定质心仍有平均模态力，请复查平衡位点。','Residual mean modal forces at fixed centroids. Check equilibrium sites.'],
  phonon_not_converged:['未得到收敛的正定自洽解。仅显示试探值。','No converged positive solution. Only trial values are available.'],
  phonon_cubic_asymmetry:['三阶导数的置换误差较大，请改变差分步长复核。','Large cubic permutation error. Repeat with another displacement.'],
  phonon_degenerate:['目标模态简并，通道依赖所选基。','Degenerate target. Channels depend on the basis.'],
  phonon_broadening:['半宽随展宽改变超过 20%，请加密网格。','Half width varies by over 20% with broadening. Refine the mesh.'],
  phonon_broad:['修正超过频率的 10%，微扰结果需谨慎。','A correction exceeds 10% of the frequency. Check perturbation theory.'],
  phonon_truncation:['人为截断三体项可能破坏声学和则。只用于敏感性检查。','Truncation can violate acoustic sum rules. Use for sensitivity only.'],
  phonon_no_tau:['有限胞、简并或分辨不足，暂不报告弛豫时间。','Relaxation time withheld for finite-cell, degenerate or unresolved response.'],
  phonon_skipped:['散射排除含频率不高于 0.01 THz 的通道。','Scattering excludes channels with frequencies at or below 0.01 THz.'],
  phonon_mapping:['位移达到参考最近邻间距一半。请排查换位、扩散和漂移。','Motion reached half the nearest reference spacing. Check exchanges, diffusion and drift.'],
  phonon_asymmetry:['动力学矩阵不完全厄米，请检查对称性。','The dynamical matrix is not fully Hermitian. Check symmetry.'],
  phonon_zero_force:['真实力平方和为零，无法计算比值。','The total squared force vanishes. Ratio unavailable.'],
  phonon_rank:['位移未覆盖全部内部自由度，无法确定有效力常数。','Displacements do not span all internal degrees of freedom. Force constants undetermined.'],
  phonon_condition:['位移协方差矩阵条件较差，请增加独立采样。','Ill-conditioned displacement covariance. Add independent samples.'],
  phonon_holdout:['留出相对误差超过 30% 或真实力为零。请检查参考和样本。','Holdout relative error above 30% or zero force. Check sites and samples.'],
  phonon_bath:['所选段未确认全程为 NVE。热浴可能改变谱线。','The selected block is not confirmed as pure NVE. A thermostat may alter the spectra.'],
  phonon_drift:['前后半段平均温度相差超过总体平均的 20%，请检查平衡。','Half-block temperatures differ by over 20% of the mean. Check equilibration.'],
  phonon_short:['采样不足 1 ps。低频和展宽易受截断影响。','Less than 1 ps of data. Check low-frequency and finite-time broadening.'],
  dho_overdamped:['临界或过阻尼，不能使用简化振荡寿命。','Critical or overdamped. No oscillatory lifetime.'],
  dho_unresolved:['拟合窗、谱点或频率分辨率不足。不报寿命。','Insufficient window, bins or resolution. Lifetime withheld.'],
  dho_blocks:['分块不稳定或每块谱点不足。不报寿命。','Unstable or under-resolved blocks. Lifetime withheld.'],
  dho_mismatch:['单峰残差过大或疑似重叠。请检查原谱。','Poor single-peak fit or possible overlap. Inspect raw power.']
};
