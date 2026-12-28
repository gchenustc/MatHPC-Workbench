import {openTaskPicker} from './calculation-task-picker.mjs';
import {groups,tasks,taskText} from './potential-tasks.mjs';

// Presentation only. Job IDs, archived settings and the model preflight
// continue to come from potential-tasks. Keep the detailed help on hover.
const icons={
  'energy': [
    'M4 3v17h16M7 12h2l3-6 3 11 2-5h4',
    'M2 5c5 0 5 13 10 13s6-12 10-12M12 4v9m-3-3 3 3 3-3',
    'M4 6h14M4 12h9M4 18h6m9-7v9l-3-3m3 3 3-3',
    'M3 17l4-8 4 4 5-9 5 12M4 21h16',
    'M2 8q4 16 9 0t11 0M5 8l4-5m-4 0h4v4'
  ],
  'waves': [
    'M2 12h3c3 0 3-8 6-8s3 16 6 16 2-8 5-8',
    'M4 3v17h17M6 16l5-9 4 6 5-9',
    'M3 6h18M3 12h18M3 18h18M8 4v4m8 2v4m-5 2v4',
    'M4 14c3 0 3-8 6-8s3 12 6 12 2-6 5-6M3 3v18h18'
  ],
  'nodes': [
    'M5 8a3 3 0 1 1 0-6 3 3 0 0 1 0 6M19 22a3 3 0 1 1 0-6 3 3 0 0 1 0 6M7 7l10 10m-8 0 8-8',
    'M12 3l8 5v8l-8 5-8-5V8zM4 8l8 5 8-5m-8 5v8',
    'M3 18h4V9h5V4h5v8h4M3 21h18',
    'M4 4h16v16H4zM4 4l16 16m0-16L4 20'
  ],
  'traces': [
    'M3 17L7 9l5 5 4-9 5 6M3 21h18',
    'M3 5l6 8 5-6 7 11M3 17l6-5 5 4 7-9',
    'M3 4v16h18M7 15l3-6 4 4 6-8',
    'M3 12h18M12 3v18m-4-4 4 4 4-4M8 7l4-4 4 4'
  ]
};
const section=(zh,en,paths,items)=>[[zh,en],items.map((card,i)=>[...card,paths[i]])];

export const taskSections={
  energy:[
    section('单个结构','One structure',icons.energy,[
      ['single','单点能与力','Single point','固定当前构型','Energy and forces at fixed geometry'],
      ['relax','结构优化','Relaxation','降低残余力，可施加压力','Relax atoms or apply pressure']
    ]),
    section('多构型与搜索','Candidates and search',icons.energy,[
      ['batch','批量单点','Batch ranking','按组成和边界分组排序','Rank by composition and boundary'],
      ['search','扰动再优化','Perturb and relax','对比原结构与扰动起点','Compare original and perturbed starts'],
      ['minimaHopping','跳出局部极小','Minima hopping','定胞短跑后再弛豫','Brief escapes and relaxation']
    ])
  ],
  enhanced:[
    section('自适应偏置','Adaptive bias',icons.waves,[
      ['biasMeta','元动力学','MetaD','用高斯偏置跨越势垒','Deposit Gaussian bias'],
      ['biasOpes','概率增强采样','OPES','固定核宽，保留历史','Fixed bandwidth and full history'],
      ['biasReference','端点相似度','Endpoint MetaD','按首末帧描述符加偏置','Bias endpoint similarities'],
      ['biasResume','接续偏置轨迹','Resume bias','恢复 MetaD 或 OPES 历史','Restore MetaD or OPES state']
    ]),
    section('多窗口与重加权','Windows and reweighting',icons.waves,[
      ['biasUmbrella','伞形采样','Umbrella sampling','WHAM 或 MBAR 合并窗口','Combine with WHAM or MBAR'],
      ['biasBand','路径伞窗','Path umbrellas','沿 NEB 图像布窗','Use images from NEB'],
      ['freeEnergyCorrection','自由能修正','Free energy correction','重加权 NVT 快照','Reweight NVT snapshots']
    ]),
    section('副本与扩展系综','Replicas and expanded ensembles',icons.waves,[
      ['biasExchange','温度副本交换','Replica exchange','相邻温度配对尝试交换','Exchange neighboring temperatures'],
      ['biasExpanded','多温多压采样','Expanded ensemble','在温压状态间切换','Switch between T and P states']
    ]),
    section('学习集体变量','Learn collective variables',icons.waves,[
      ['biasTrajectories','双轨迹准备','Pair of runs','训练和验证分别采样','Separate train and test runs'],
      ['biasLearn','慢变量与局部熵','Slow modes and entropy','独立轨迹验证','Validate on a separate run'],
      ['biasLearned','沿学习坐标采样','Learned coordinate','用已验证坐标做良温采样','Bias a frozen coordinate']
    ])
  ],
  thermal:[
    section('热性质与结构变化','Thermal and structural response',icons.waves,[
      ['thermalGrid','温压扫描','Thermal scan','热膨胀、热容与压缩','Expansion and heat capacity'],
      ['thermalOrder','升降温序参量','Heat and cool','投影参考结构模式','Project structural order'],
      ['thermalReplay','轨迹序参量','Replay order','对照首帧逐帧分析','Check against first frame']
    ]),
    section('自由能与共存','Free energy and coexistence',icons.waves,[
      ['thermalAnchor','晶体自由能','Crystal free energy','Einstein 晶体积分','Einstein crystal integration'],
      ['thermalPhase','多晶型自由能差','Polymorphs','比较同组成晶体','Compare free energies'],
      ['thermalCoexist','固液共存','Solid–liquid interface','跟踪长盒内界面','Track an elongated cell']
    ])
  ],
  alloy:[
    section('选择成分条件','Choose the composition constraint',icons.nodes,[
      ['alloySwap','定成分交换','Fixed composition','MC / MD 交换子晶格元素','MC / MD site swaps'],
      ['alloySemi','半巨正则','Semi-grand canonical','SGC / VC-SGC 化学势扫描','SGC / VC-SGC potential scan']
    ])
  ],
  transport:[
    section('粒子输运与流变','Particle transport and flow',icons.traces,[
      ['diffusionTensor','扩散张量','Diffusion tensor','从展开轨迹拟合主轴','Fit axes to unwrapped motion'],
      ['ionConduction','离子电导','Ionic conduction','选择载流离子','Select mobile ions'],
      ['shearViscosity','液体黏度','Viscosity','从 NVE 应力与速度分析','NVE stresses and velocities']
    ]),
    section('热输运','Heat transport',icons.traces,[
      ['heatRelaxation','热扩散','Heat relaxation','分区热弛豫与直接热流','Relaxation or direct flow'],
      ['thermalCurrent','热流与热导率','Heat conductivity','导入多体热流序列','Import heat currents'],
      ['phononTransport','声子输运','Phonon transport','BTE 单模近似或 Wigner','BTE-RTA or Wigner']
    ]),
    section('结构识别','Structure analysis',icons.traces,[
      ['localPhases','局域相与晶粒','Phases and grains','12 或 14 近邻模板','12 or 14 neighbor templates'],
      ['networkRings','网络与环','Network rings','跟踪周期镜像与环结构','Track periodic rings'],
      ['scattering','散射与分布','Scattering and PDF','周期峰或团簇 Debye 和','Lattice peaks or Debye sums']
    ])
  ],
  evaluation:[
    section('势间对照与自检','Compare and check models',icons.traces,[
      ['modelSpread','多势分歧','Model disagreement','按逐原子力差筛选','Rank differences in forces'],
      ['endpointCheck','优化终点复核','Relaxed structures','交叉计算相对能和力','Cross-check energies and forces'],
      ['derivativeCheck','能量导数','Energy derivatives','差分核对力和应力','Finite differences']
    ]),
    section('对照参考数据','Use reference data',icons.traces,[
      ['referenceRegions','温压分区验势','Validation by region','按温压和组成查误差','Group errors by T, P and composition'],
      ['modelCalibration','参考力误差','Force errors','检查多势预警漏报','Check for missed warnings']
    ])
  ],
  electronic:[
    section('模型预测','Predict with a model',icons.waves,[
      ['magnetic','位点磁矩','Site moments','CHGNet 估算磁矩大小','CHGNet moment magnitudes']
    ]),
    section('导入独立电子计算','Analyze independent electronic calculations',icons.waves,[
      ['electronicDos','态密度与带隙','DOS and gaps','按温度对齐电子计算结果','Align electronic results by temperature'],
      ['opticalSpectra','红外与拉曼','IR and Raman','需偶极或极化率序列','Import dipoles or polarizabilities']
    ])
  ],
  pressure:[
    section('加载与扫描','Loading and scans',icons.traces,[
      ['pressure','逐压力优化','Pressure series','跟踪晶格与焓','Track cell and enthalpy'],
      ['cycle','加压与卸压','Load and unload','比较往返路径','Compare both paths'],
      ['scan','体积扫描','Volume scan','固定分数坐标','Fixed fractional sites']
    ]),
    section('结构与稳定性','Structures and stability',icons.traces,[
      ['screen','高压构型筛选','Screen structures','同一外压比较焓','Compare enthalpies at one pressure'],
      ['phases','多相焓比较','Phase enthalpies','比较同组成结构','Use matching compositions'],
      ['pressureHull','高压凸包','Pressure hull','二元或三元分解','Binary or ternary phases']
    ]),
    section('相界','Phase boundaries',icons.traces,[
      ['phaseBracket','细化相变压力','Transition pressure','细分焓差变号区间','Refine an enthalpy crossing'],
      ['coexistenceLine','温压共存线','Coexistence line','从已知共存点推算','Start at a verified coexistence point']
    ])
  ],
  vibration:[
    section('振动与色散','Vibrations and bands',icons.waves,[
      ['molecular','分子振动','Molecular modes','去除整体平移和转动','Remove translation and rotation'],
      ['gamma','Γ 点振动','Γ-point modes','只检查输入晶胞的 Γ 点','Screen the zone center'],
      ['phonons','声子色散与态密度','Phonons and DOS','超胞有限位移','Finite supercell displacements'],
      ['qha','准谐热膨胀','Quasi-harmonic expansion','多体积重算声子','Recompute phonons by volume']
    ]),
    section('轨迹与谱线','Trajectories and spectra',icons.waves,[
      ['vacf','速度谱与振动态密度','Velocity spectrum','等间隔定胞轨迹','Use equally spaced velocities'],
      ['dynamicStructure','动态结构因子','Dynamic structure factor','密度与电流谱','Density and current spectra'],
      ['modePower','模态谱与阻尼','Mode damping','拟合简并模态功率','Fit mode-resolved power'],
      ['dhoFit','外部谱线拟合','Fit an imported peak','单阻尼振子，无背景项','One oscillator, no background']
    ]),
    section('有限温度','Finite temperature',icons.waves,[
      ['effectivePhonons','温度有效力常数','Effective force constants','同温定容轨迹拟合','Fit a fixed-cell trajectory'],
      ['tdepFit','TDEP 力匹配','TDEP force matching','同序参考超胞与留出检验','Validate against held-out forces'],
      ['tdepBands','TDEP 色散','TDEP bands','导入匹配原胞的力常数','Import compatible force constants'],
      ['selfConsistent','自洽声子','Self-consistent phonons','估算 Γ 基辅助频率','Auxiliary frequencies in a Γ basis']
    ]),
    section('非谐性与软化','Anharmonicity and softening',icons.waves,[
      ['anharmonicity','非谐性','Anharmonicity','分解位点残余力贡献','Resolve site contributions'],
      ['modeSoftening','受压声子软化','Mode softening','按本征矢跟踪模式','Track modes by eigenvectors'],
      ['modeScattering','模态高阶耦合','Mode coupling','有限胞三阶与四阶项','Cubic and quartic terms'],
      ['tdepScattering','TDEP 三声子自能','TDEP self-energy','导入二、三阶力常数','Import second and third orders']
    ])
  ],
  elastic:[
    section('弹性常数','Elastic constants',icons.traces,[
      ['elastic','弹性与稳定性','Elastic stability','正负应变估算刚度与模量','Use paired strains'],
      ['thermalElastic','等温弹性响应','Thermal elasticity','由热态应力求斜率','Measure thermal stress slopes']
    ]),
    section('应变加载','Apply strain',icons.traces,[
      ['uniaxial','单轴拉伸或压缩','Uniaxial strain','固定横向晶胞','Fix transverse cell vectors'],
      ['shear','剪切失稳筛查','Shear stability','按工程剪应变查负斜率','Flag negative tangent slopes']
    ])
  ],
  defect:[
    section('点缺陷','Point defects',icons.nodes,[
      ['vacancy','空位形成能','Vacancy','移除一个位点','Remove one atom'],
      ['interstitial','间隙形成能','Interstitial','按分数坐标插入','Set a fractional position'],
      ['substitution','替位形成能','Substitution','替换位点元素','Change a species']
    ]),
    section('重构与相互作用','Reconstruction and interactions',icons.nodes,[
      ['defectSearch','中性缺陷重构','Defect search','多起点弛豫去重','Relax multiple starts'],
      ['defectConvergence','超胞收敛','Size convergence','逐级扩胞比较','Compare increasing sizes'],
      ['vacancyBinding','掺杂空位结合','Vacancy binding','对照单缺陷和缺陷对','Isolated and paired defects']
    ]),
    section('表面与吸附','Surfaces and adsorption',icons.nodes,[
      ['surface','表面能','Surface energy','对照同配比体相','Use a matched bulk'],
      ['adsorb','吸附高度','Adsorption height','沿表面法线扫描','Scan the slab normal'],
      ['adsorb2d','吸附位点','Adsorption map','定高二维采样','Scan a 2D grid']
    ]),
    section('界面与形貌','Interfaces and morphology',icons.nodes,[
      ['interface','界面结合与分离功','Interface binding','对照两侧独立层','Compare with separate slabs'],
      ['slipBarrier','广义层错能','Stacking fault','平移一侧原子','Shift one side rigidly'],
      ['wulffShape','Wulff 晶形','Wulff shape','导入各面表面能','Use facet energies']
    ])
  ],
  path:[
    section('路径与鞍点','Paths and saddles',icons.nodes,[
      ['neb','弹性带 · NEB','NEB path','优化定胞反应路径','Fixed-cell path optimization'],
      ['cineb','攀爬图像 · CI-NEB','CI-NEB path','提升最高内部图像','Refine the highest interior image'],
      ['dimer','Dimer 鞍点搜索','Dimer search','从单构型探测曲率','Probe curvature from one geometry'],
      ['variableCellPath','变胞相变路径','Variable-cell path','联合优化晶胞与原子','Optimize cell and atoms together']
    ]),
    section('势能面与势垒','Energy surfaces and barriers',icons.nodes,[
      ['diffusion','扩散能垒','Diffusion barrier','刚性扫描两端点','Rigid path estimate'],
      ['pes1d','一维势能面','1D energy scan','沿轴移动单原子','Move one atom along an axis'],
      ['pes2d','二维势能面','2D energy surface','双轴扫描单原子','Scan one atom on a grid']
    ]),
    section('跃迁动力学','Transition kinetics',icons.nodes,[
      ['harmonicRate','谐过渡态速率','HTST rates','由势垒和频率估算','Use barriers and frequencies'],
      ['committor','过渡态短轨迹','Committor trials','统计到达两侧的比例','Measure basin probabilities'],
      ['jumpNetwork','跃迁网络扩散','Jump network','从跃迁速率模拟','Sample from jump rates']
    ])
  ]
};

const names=new Map(groups.map(([id,zh,en])=>[id,[zh,en]]));
const cards=new Map(Object.values(taskSections).flatMap(sections=>
  sections.flatMap(([,items])=>items.map(item=>[item[0],item]))));

export function methodPicker(ui,task,choose){
  const {el,btn,tr}=ui;
  const trigger=btn('','chooseMethod',open,'pw-md-switch');
  trigger.setAttribute('aria-haspopup','dialog');
  const name=el('strong'),arrow=el('span','','⌄');
  arrow.setAttribute('aria-hidden','true');
  trigger.append(name,arrow);
  function render(quick){
    const key=task.value,entry=cards.get(key);
    trigger.hidden=quick||!entry;
    if(trigger.hidden)return;
    name.textContent=tr(entry[1],entry[2]);
    trigger.title=taskText(key,ui.english)+' · '+tr(entry[3],entry[4]);
    trigger.setAttribute('aria-label',tr('切换计算任务，当前为','Change task, current selection is ')+taskText(key,ui.english));
  }
  function open(){
    const currentKey=task.value,group=tasks[currentKey][0];
    return openTaskPicker(ui,{title:names.get(group),sections:taskSections[group],currentKey,trigger,choose,
      help:key=>taskText(key,ui.english)+' · '+tasks[key][ui.english?4:3]});
  }
  return {trigger,render};
}
