import {potentials} from './energy-calculator.mjs';

const field=(key,zh,en,value,extra)=>({key,label:[zh,en],value,...extra});
const num=(key,zh,en,value,min,max,step=1,extra)=>field(key,zh,en,value,{min,max,step,...extra});
const pick=(key,zh,en,value,options,extra)=>field(key,zh,en,value,{options,...extra});
const models=Object.values(potentials).filter(m=>!m.molecular&&!m.local).map(m=>[m.id,m.name,m.name]);
const committee=[
  pick('partner','第二势','Second model','mattersim',models),
  pick('third','第三势（可选）','Third model (optional)','none',[['none','不使用','None'],...models])
];
const stride=[
  num('skip','跳过构型数','Skip structures',0,0,29999),
  num('stride','每隔多少帧取样','Frame stride',1,1,30000),
  num('take','构型数（0 为剩余全部）','Count (0 for remaining)',0,0,2000)
];
const more={more:true};
const confirmed=(key,zh,en)=>field(key,zh,en,false);
const data=(group,title,hint,fields,dataHelp)=>({group,extra:'data',title,hint,fields,dataHelp});
const anchor=[
  '单点仅记录当前结构，分析只用导入的电学数据。',
  'The single point records the current geometry only. Analysis uses exclusively imported electrical data.'
];
export const catalogue={
  modelSpread:{group:'evaluation',extra:'packet',requiresModel:true,
    title:['多势分歧与复算候选','Model disagreement and candidates for review'],
    hint:['对同一段所选几何，用当前选择的两或三种势重新计算。按最大两两力矢量差排序。各势每原子能量按相同组成分别归零。分歧不能替代误差。',
      'Recompute one segment with two or three selected models. Rank by maximum pairwise force-vector difference. Each model has a separate per-atom energy baseline at fixed composition. Disagreement alone cannot establish accuracy.'],
    fields:[...committee,num('segment','来源段号（从 1 起）','Input segment (from 1)',1,1,30000),...stride,
      num('reviewBudget','复算名额','Review budget',5,1,100,1,{help:['限制送出复算的帧数。所有取样帧仍会逐势计算。','Limits exported candidates. Each model still evaluates the full sample.']}),
      num('frameGap','最小原帧间隔','Minimum source frame gap',1,1,30000,1,more),
      pick('spotCheck','低分歧抽查','Low-spread check','one',[
        ['one','预留一个名额','Reserve one slot'],['none','不预留','No reservation']],more)]},
  referenceRegions:data('evaluation',['压力与温度分区验势','Pressure and temperature validation'],
    ['按参考压力、温度和组成分区。点选格子查看误差最大的结构。','Group by reference pressure, temperature and composition. Pick a cell to inspect its worst case.'],
    [field('pCuts','压力分界 (GPa)','Pressure cuts (GPa)','0, 10, 50',{help:['逗号分隔。边界值归入较高一档。','Comma-separated. Each cut belongs to the higher bin.']}),
      field('tCuts','温度分界 (K)','Temperature cuts (K)','300, 1000'),
      field('holdoutGroup','留出整组 config_type（可选）','Hold out config_type (optional)',''),
      ...stride.map(o=>({...o,more:true})),
      num('minSamples','稀疏提醒线（帧）','Low count below (frames)',5,1,2000,1,more),
      confirmed('verified','已核对参考来源、单位、原子顺序和应力符号','Reference provenance, units, site order and stress sign verified')],
    ['每帧需三维周期 ExtXYZ，含 Lattice、Properties=species:S:1:pos:R:3:forces:R:3（Å、eV/Å）、temperature_K 和 pressure_GPa。压力也可由九项 stress（eV/Å³，拉伸为正）或 virial（eV，压缩为正）给出。可附 energy（eV）。用 config_type 区分来源。',
    'Each periodic ExtXYZ frame needs Lattice, Properties=species:S:1:pos:R:3:forces:R:3 (Å, eV/Å), temperature_K and pressure_GPa. Nine stress (eV/Å³, tension positive) or virial (eV, compression positive) entries can supply pressure. Optional energy in eV. Use config_type for each source.']),
  modelCalibration:data('evaluation',['参考力复核与漏报检查','Reference force errors and missed cases'],
    ['重算导入的几何，按来源分组。以主势最大逐原子矢量误差判异常，两两力差作预警。阈值由你给定，未训练通用误差模型。',
     'Recompute the imported geometries by source. Compare the first model’s largest site error against pairwise force alerts. Choose thresholds for this study only.'],
    [...committee,num('alert','分歧预警线 (eV/Å)','Disagreement alert (eV/Å)',.25,.00001,1e4,.01),
      num('errorLimit','主势误差线 (eV/Å)','First-model error limit (eV/Å)',.25,.00001,1e4,.01),
      field('holdoutGroup','完整留出组 config_type（可空）','Hold out config_type (optional)','',more),
      ...stride.map(o=>({...o,more:true})),
      confirmed('verified','已核对参考来源、单位、原子顺序和应力符号','Reference provenance, units, site order and stress sign verified')],
    ['多帧 ExtXYZ，每帧写 Lattice 和 Properties=species:S:1:pos:R:3:forces:R:3，坐标 Å，力 eV/Å。可附 config_type、energy (eV)、pressure_GPa 和九项 stress (eV/Å³，拉伸为正) 或 virial (eV，压缩为正)。',
      'Multi-frame ExtXYZ, with Lattice and Properties=species:S:1:pos:R:3:forces:R:3 in Å and eV/Å. Optional config_type, energy (eV), pressure_GPa and nine stress values (eV/Å³, tensile positive) or virial values (eV, compression positive).']),
  electronicDos:data('electronic',['热构型电子态密度与带隙','Electronic DOS and gaps over thermal snapshots'],
    ['输入同一体系的独立电子计算。按晶格温度分组，按费米能或共同参考对齐。带隙仅由已占据和空态判定，部分占据时标出歧义。电子温度与绘图展宽分开记录。',
     'Supply independent electronic calculations for the same system. Group by ionic temperature and align to EF or a shared reference. Use occupied and empty states for gaps. Flag partial occupations. Keep electronic temperature and plot broadening separate.'],
    [pick('alignment','能量参考','Energy reference','fermi',[['fermi','逐帧费米能','EF of each snapshot'],['common','逐帧给定的同一参考','Provided common reference']]),
      num('lower','能窗下限 (eV)','Window minimum (eV)',-5,-500,500,.01),
      num('upper','能窗上限 (eV)','Window maximum (eV)',5,-500,500,.01),
      num('intervals','能窗区间数','Grid intervals',500,8,5000,1,more),
      num('sigma','离散态高斯标准差 (eV)','Gaussian σ for discrete states (eV)',.1,.0001,20,.001,more),
      num('occupationTol','占据分数容差','Fractional occupation tolerance',.001,0,.1,.0001,more),
      confirmed('verified','已核对来源、构型、电子数、k 点权重和能量参考','Sources, snapshots, electron count, k weights and energy reference verified')],
    ['JSON 数组。每项如 {"T":300,"Te":0,"EF":0,"electrons":2,"states":[[-1,2,1],[1,2,0]]}。各列为 eV、含简并的状态权重、占据分数。也可将 states 替换为 dos 的 [eV,态数/eV] 数组（无带隙）。共同参考另填 zero (eV)，等权抽取去相关构型。 '+anchor[0],
      'JSON array. Example item {"T":300,"Te":0,"EF":0,"electrons":2,"states":[[-1,2,1],[1,2,0]]}. Rows give eV, weight including degeneracy, occupied fraction. Alternatively use dos rows [eV,states/eV] without gaps. Add zero (eV) for a shared reference. Use equal-weight decorrelated snapshots. '+anchor[1]]),
  opticalSpectra:data('electronic',['偶极红外与极化率拉曼','Dipole IR and polarizability Raman'],
    ['仅接受独立的电响应时间序列。给出经典红外相对谱形或非共振拉曼张量相关及粉末偏振分量。无仪器、激光和量子强度修正，不给绝对截面。',
     'Independent electrical time series only. Relative classical IR lineshape or nonresonant Raman tensor correlations and powder polarization components. No laser, instrument, quantum intensity factors or absolute cross sections.'],
    [pick('response','物理量与单位','Response and units','dipole',[['dipole','总偶极 (D)','Total dipole (D)'],
      ['polarization','连续极化 (C/m²)','Continuous polarization (C/m²)'],['raman','对称极化率 (Å³)','Symmetric polarizability (Å³)']]),
      pick('window','窗函数','Window','hann',[['hann','汉宁窗','Hann'],['rect','矩形窗','Rectangular']]),
      confirmed('verified','已核对电响应来源、单位、连续分支和等间隔时间','Electrical provenance, units, continuous branch and regular timing verified')],
    ['每段首行 @ dipole_D 300 或 @ polarization_Cm2 300 或 @ alpha_A3 300，末项为 K。每段至少 16 行，空格分隔时间 fs 与 x y z 或 xx yy zz xy xz yz。定容，极化分支需预先展开。 '+anchor[0],
      'Start each block with @ dipole_D 300, @ polarization_Cm2 300 or @ alpha_A3 300 (K). At least 16 rows per block, time in fs followed by x y z or xx yy zz xy xz yz, space separated. Use fixed volume and unwrap polarization branches first. '+anchor[1]])
};
export const warningText={
  regions_scope:['区间含下限、不含上限。力按原子矢量，应力按六个独立分量。相对能按相同组成和来源的首个有能量构型归零，该构型不计入误差。','Bins include the lower limit only. RMS uses atomic force vectors and six independent stress components. Relative energy uses the first labeled frame per composition and source. This anchor is excluded from RMS.'],
  regions_unheld:['未留出完整来源。误差只描述本次样本。','No entire source held out. Errors describe these samples only.'],
  regions_empty:['空格没有样本，不插值也不外推。','Empty cells have no samples. No interpolation or extrapolation.'],
  review_no_spot:['没有分歧更低且符合间隔的独立构型。名额留给其余候选。','No distinct lower-spread frame met the spacing rule. Other candidates can use the slot.'],
  review_short:['筛选后可用构型不足，余下名额留空。','Fewer eligible geometries than slots. Unused slots stay empty.'],
  ref_unverified:['分歧是复算线索。多个模型也可能同时偏离参考。','Use disagreement to prioritize review. Different models may share errors.'],
  ref_stress_missing:['存在没有完整应力的样本，相应应力项留空。','Some samples lack full stress tensors. Affected entries are blank.'],
  ref_no_holdout:['没有完整留出来源。误报和漏报仅作本组描述。','No held-out source. False alarms and misses describe the selected data only.'],
  ref_sparse:['样本不足，不能据此评估泛化。','Insufficient samples for generalization.'],
  ref_baseline:['同组能量样本不足，相应相对能或误差留空。','Insufficient energy samples within a group. Some relative energies or errors are blank.'],
  ref_fractional:['存在部分占据态。金属、掺杂或电子展宽均可能导致此现象，相关带隙留空。','Partial occupations can indicate a metal, doping or smearing. Affected gaps are blank.'],
  ref_no_gap:['仅有态密度或缺少占据边界，未推断带隙。','DOS alone or missing occupation edges. No gap inferred.'],
  ref_coverage:['部分能量超出实测网格，缺少覆盖的平均值留空。','Missing DOS coverage. Means require every snapshot to cover that energy.'],
  ref_grid:['网格不足以分辨所选展宽，请增加区间数。','Grid too coarse for the chosen broadening. Increase the number of intervals.'],
  ref_window:['部分态或高斯尾落在所选能窗外。','The requested window clips states or Gaussian tails.'],
  ref_electrical:['电学响应来自导入文件，单点势只记录当前结构。','Electrical response comes from the imported data. The potential only records the current structure.'],
  ref_silent:['电学响应没有可分辨的涨落，未给出峰位。','No resolvable response fluctuations. Peak withheld.'],
  ref_short:['电响应采样短，峰接近分辨率或奈奎斯特界限。请延长采样或缩短步长。','Short record or peak near resolution or Nyquist limit. Sample longer or more frequently.']
};
