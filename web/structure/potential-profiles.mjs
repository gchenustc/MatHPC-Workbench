// Short, source-linked descriptions for the potential chooser.
// Each bilingual pair is [简体中文, English]. Conditions describe published data,
// not a guarantee of accuracy for a user's structure.
const matConditions = ['官方未给出可作适用保证的统一温度/压力范围。', 'No uniform temperature or pressure range is stated as an applicability guarantee.'];
const mats = ['面向周期材料结构的能量、力和应力预测。', 'For energy, force, and stress prediction on periodic materials.'];

export const potentialProfiles = {
  nep89: {
    title: 'NEP89 · GPUMD 5.0', source: 'https://zenodo.org/records/19536370',
    system: ['面向多元素无机与有机原子体系，覆盖 89 种元素。', 'For multielement inorganic and organic atomistic systems, covering 89 elements.'],
    pro: ['论文展示其在大规模材料和分子动力学中的应用。', 'The paper demonstrates applications to large-scale materials and molecular dynamics.'],
    con: ['精度取决于目标化学环境。论文示例不构成通用精度保证。', 'Accuracy depends on the target chemistry. The examples are not a general accuracy guarantee.'],
    conditions: ['论文材料未给出统一温度/压力保证范围。', 'The paper does not state a uniform guaranteed temperature/pressure range.'],
    evidence: ['NEP89 随 GPUMD 5.0 发布；作者 Zenodo 记录提供模型、数据和演示文件。', 'NEP89 is distributed with GPUMD 5.0; the authors’ Zenodo record provides the model, data, and demonstrations.'],
    license: 'NEP89 model: CC BY 4.0, per the authors’ Zenodo record.'
  },
  mattersim: {
    title: 'MatterSim v1.0.0 1M', source: 'https://github.com/microsoft/mattersim/blob/65aab86a76f60bce5802f749ca99d5b0dab81a0c/MODEL_CARD.md',
    system: [mats[0] + ' 1M 轻量版本，M3GNet 架构。', mats[1] + ' Lightweight 1M variant using M3GNet.'],
    pro: ['模型卡称 1M 版本运行较快，并列出多组材料测试结果。', 'The model card describes 1M as faster and reports results on several materials test sets.'],
    con: ['模型卡指出其对有机聚合物的准确性较低。表面、界面及长程作用的定量研究建议先微调。', 'The model card notes lower accuracy for organic polymers. Fine-tuning is recommended for quantitative work on surfaces, interfaces, and long-range interactions.'],
    conditions: ['模型卡描述 0–5000 K、最高 1000 GPa。这是作者给出的范围，不是对任意结构的保证。', 'The model card describes 0–5000 K and up to 1000 GPa. This stated scope is not a guarantee for arbitrary structures.'],
    evidence: ['权重名 MatterSim-v1.0.0-1M.pth。模型卡列 880K 参数和 3M 训练数据规模。', 'Checkpoint: MatterSim-v1.0.0-1M.pth. The model card lists 880K parameters and a training-data size of 3M.'],
    license: 'Microsoft MatterSim model card: MIT.'
  },
  ms5: {
    title: 'MatterSim v1.0.0 5M', source: 'https://github.com/microsoft/mattersim/blob/65aab86a76f60bce5802f749ca99d5b0dab81a0c/MODEL_CARD.md',
    system: [mats[0] + ' 5M 较大型版本，M3GNet 架构。', mats[1] + ' Larger 5M variant using M3GNet.'],
    pro: ['模型卡称其比 1M 版本更准确，并列出材料与温压测试结果。', 'The model card describes it as more accurate than 1M and reports materials and temperature/pressure tests.'],
    con: ['模型卡指出其对有机聚合物的准确性较低。表面、界面及长程作用的定量研究建议先微调。', 'The model card notes lower accuracy for organic polymers. Fine-tuning is recommended for quantitative work on surfaces, interfaces, and long-range interactions.'],
    conditions: ['模型卡描述 0–5000 K、最高 1000 GPa。这不是对任意结构的适用保证。', 'The model card describes 0–5000 K and up to 1000 GPa. This is not an applicability guarantee for arbitrary structures.'],
    evidence: ['权重名 MatterSim-v1.0.0-5M.pth。模型卡列 4.5M 参数和 6M 训练数据规模。', 'Checkpoint: MatterSim-v1.0.0-5M.pth. The model card lists 4.5M parameters and a training-data size of 6M.'],
    license: 'Microsoft MatterSim model card: MIT.'
  },
  tugamp: {
    title: 'Tuga-FF v1-mp', source: 'https://hub.valency.io/works/W_x3n3zjgb_v1',
    system: ['以 MPtrj 与 Alexandria 数据微调的材料势；底模基于 OMat24。', 'Materials potential fine-tuned on MPtrj and Alexandria data; base model uses OMat24.'],
    pro: ['与 Materials Project 风格材料数据相匹配；支持能量、力和应力。', 'Targets Materials Project-style material data; supports energy, force, and stress.'],
    con: ['训练集来源不代表对每种材料或参考理论都有同等精度。', 'Training-data coverage does not imply equal accuracy for every material or reference theory.'],
    conditions: [matConditions[0], matConditions[1]],
    evidence: ['作者仓库列出 v1-mp 注册名；训练细节见作者论文。', 'The author repository lists v1-mp; training details are in the authors’ paper.'],
    license: 'Repository code: MIT; checkpoint-weight license not separately stated in the cited source.'
  },
  tuga3d: {
    title: 'Tuga-FF v1-matpes-3d', source: 'https://hub.valency.io/works/W_x3n3zjgb_v1',
    system: ['针对 MatPES 三维体相晶体数据微调；底模基于 OMat24。', 'Fine-tuned on MatPES 3D bulk-crystal data; base model uses OMat24.'],
    pro: ['训练重点是三维体相材料；支持能量、力和应力。', 'Training focuses on 3D bulk materials; supports energy, force, and stress.'],
    con: ['数据重点不覆盖所有低维、分子或高压场景。', 'Its data focus does not cover all low-dimensional, molecular, or high-pressure settings.'],
    conditions: [matConditions[0], matConditions[1]],
    evidence: ['作者仓库注册名 v1-matpes-3d；论文说明以约 7.0M MatPES 3D 结构微调。', 'Author registry name v1-matpes-3d; the paper reports fine-tuning on about 7.0M MatPES 3D structures.'],
    license: 'Repository code: MIT; checkpoint-weight license not separately stated in the cited source.'
  },
  tuga: {
    title: 'Tuga-FF v1-matpes-all', source: 'https://hub.valency.io/works/W_x3n3zjgb_v1',
    system: ['MatPES 全集微调，含 0D 集群、1D/2D/3D 结构及高压材料。', 'Fine-tuned on full MatPES coverage: 0D clusters, 1D/2D/3D structures, and high-pressure materials.'],
    pro: ['相较 3D 专项版，训练数据包含更多维度及高压结构。', 'Compared with the 3D-focused variant, training data includes more dimensionalities and high-pressure structures.'],
    con: ['训练覆盖更广不等于每种化学组成或压力下都有可靠精度。', 'Broader training coverage does not guarantee reliable accuracy for every composition or pressure.'],
    conditions: ['训练数据包含 25–150 GPa 高压结构；没有统一适用保证。', 'Training data includes high-pressure structures from 25 to 150 GPa; no uniform applicability guarantee is stated.'],
    evidence: ['作者论文列出全 MatPES 约 21.4M 帧，含 0D–3D 与高压数据。', 'The authors’ paper lists about 21.4M full-MatPES frames spanning 0D–3D and high-pressure data.'],
    license: 'Repository code: MIT; checkpoint-weight license not separately stated in the cited source.'
  },
  orbmpa: {
    title: 'Orb-v3 conservative inf MPA', source: 'https://github.com/orbital-materials/orb-models',
    system: ['MPA（MPtrj + Alexandria）材料数据。inf 是上游检查点名称，本地实现限于 6 Å 内最近 120 个原子。', 'Materials Project + Alexandria (MPA) data. “inf” is the upstream checkpoint name. The local implementation uses the nearest 120 atoms within 6 Å.'],
    pro: ['保守模型由能量导数计算力和应力，并输出逐原子力置信度。', 'The conservative model derives forces and stress from energy and outputs per-atom force confidence.'],
    con: ['导数计算增加推理开销。置信度不代表误差保证。', 'Derivative calculations add inference cost. Confidence is not an error guarantee.'],
    conditions: [matConditions[0], matConditions[1]],
    evidence: ['orb-models 0.5.5 预训练配置设 max_num_neighbors=120。', 'The orb-models 0.5.5 pretrained configuration sets max_num_neighbors=120.'],
    license: 'Orb repository and model release: Apache-2.0.'
  },
  orbomat: {
    title: 'Orb-v3 conservative inf OMAT', source: 'https://github.com/orbital-materials/orb-models',
    system: ['OMat24 材料数据。inf 是上游检查点名称，本地实现限于 6 Å 内最近 120 个原子。', 'OMat24 materials data. “inf” is the upstream checkpoint name. The local implementation uses the nearest 120 atoms within 6 Å.'],
    pro: ['该保守模型从能量导出力和应力，并带有置信度头。', 'This conservative model derives forces and stress from energy and includes a confidence head.'],
    con: ['导数计算成本高于直接力模型。训练数据不构成所有体系的精度保证。', 'Derivative calculations cost more than direct-force models. Training data does not guarantee accuracy for every system.'],
    conditions: [matConditions[0], matConditions[1]],
    evidence: ['orb-models 0.5.5 预训练配置设 max_num_neighbors=120。', 'The orb-models 0.5.5 pretrained configuration sets max_num_neighbors=120.'],
    license: 'Orb repository and model release: Apache-2.0.'
  },
  orbmol: {
    title: 'OrbMol conservative', source: 'https://huggingface.co/Orbital-Materials/OrbMol',
    system: ['OMol25 分子体系；可显式输入总电荷和自旋多重度。', 'OMol25 molecular systems; accepts explicit total charge and spin multiplicity.'],
    pro: ['面向带电、开壳层分子及金属配合物等分子化学场景。', 'Targets molecular chemistry including charged/open-shell systems and metal complexes.'],
    con: ['分子模型不应直接视为周期材料模型；电荷与自旋需正确提供。', 'Do not treat it as a periodic-materials model; charge and spin must be supplied correctly.'],
    conditions: [matConditions[0], matConditions[1]],
    evidence: ['Orbital-Materials 官方 HF 卡列 OMol25 训练和 conservative checkpoint。', 'The official Orbital-Materials HF card lists OMol25 training and the conservative checkpoint.'],
    license: 'HF model card: Apache-2.0.'
  },
  macempa: {
    title: 'MACE-MPA-0 · medium-mpa-0', source: 'https://github.com/ACEsuit/mace-mp/releases/tag/mace_mpa_0',
    system: ['89 元素材料势；训练数据为 MPTrj + sAlex，PBE+U。', '89-element materials potential; trained on MPTrj + sAlex at PBE+U.'],
    pro: ['MACE 官方文档称其改善材料精度及高压稳定性。', 'MACE documentation notes improved materials accuracy and high-pressure stability.'],
    con: ['适用精度仍取决于体系和目标性质；官方说明不构成逐体系保证。', 'Accuracy remains system- and property-dependent; documentation is not a per-system guarantee.'],
    conditions: [matConditions[0], matConditions[1]],
    evidence: ['官方表列 89 元素、MPTrj+sAlex、PBE+U；medium-mpa-0 于 MACE >=0.3.10 提供。', 'The official table lists 89 elements, MPTrj+sAlex, and PBE+U; medium-mpa-0 is available with MACE >=0.3.10.'],
    license: 'MACE-MPA-0: MIT.'
  },
  macemp: {
    title: 'MACE-MP-0 small', source: 'https://github.com/ACEsuit/mace-mp/releases/tag/mace_mp_0',
    system: ['面向材料的 89 元素模型，使用 MPTrj 数据和 PBE+U 参考计算。', 'An 89-element materials model trained on MPTrj data with PBE+U reference calculations.'],
    pro: ['small 是官方列出的 MACE-MP-0 模型尺寸之一；适合先评估较小模型的推理开销。', 'Small is one of the official MACE-MP-0 sizes; it is a reasonable starting point when assessing inference cost.'],
    con: ['适用精度取决于目标体系和性质，需针对任务验证。', 'Accuracy depends on the target system and property. Validate it for the intended task.'],
    conditions: [matConditions[0], matConditions[1]],
    evidence: ['MACE 官方表列 89 元素、MPTrj、PBE+U 和 small/medium/large；模型随 MACE >=0.3.6 发布。', 'The official MACE table lists 89 elements, MPTrj, PBE+U, and small/medium/large; the model is available with MACE >=0.3.6.'],
    license: 'MACE-MP-0: MIT.'
  },
  maceomat: {
    title: 'MACE-OMAT-0 small', source: 'https://github.com/ACEsuit/mace-mp/releases/tag/mace_omat_0',
    system: ['89 元素材料模型；OMat24，PBE+U / VASP 54。', '89-element materials model; OMat24, PBE+U / VASP 54.'],
    pro: ['提供 small 模型尺寸；官方文档列出声子任务作为重点应用。', 'A small model size is available; official documentation highlights phonon applications.'],
    con: ['small 尺寸与该系列其他尺寸并非同一模型；需按目标任务验证。', 'The small variant is not identical to other sizes in the family; validate for the target task.'],
    conditions: [matConditions[0], matConditions[1]],
    evidence: ['MACE OMAT release 提供 small 与 medium 检查点；官方表列 89 元素、OMAT 和 PBE+U/VASP 54。', 'The MACE OMAT release provides small and medium checkpoints; the official table lists 89 elements, OMAT, and PBE+U/VASP 54.'],
    license: 'MACE-OMAT-0: Academic Software License (ASL), per MACE documentation.'
  },
  macematpes: {
    title: 'MACE-MATPES-PBE', source: 'https://github.com/ACEsuit/mace-foundations/releases/tag/mace_matpes_0',
    system: ['89 元素材料模型；MATPES-PBE 参考数据。', '89-element materials model; MATPES-PBE reference data.'],
    pro: ['与 PBE 级别 MatPES 训练数据匹配；MACE 文档也列有 R2SCAN 对应模型。', 'Matches PBE-level MatPES data; MACE documentation also lists an R2SCAN counterpart.'],
    con: ['参考理论不同会影响能量尺度与适用性；不可把 PBE 版当作 R2SCAN 版。', 'Different reference theories affect energy scale and applicability; do not treat PBE and R2SCAN variants as interchangeable.'],
    conditions: [matConditions[0], matConditions[1]],
    evidence: ['MACE 官方表列 PBE 与 R2SCAN 两种 MatPES 模型，均为 89 元素；许可为 ASL。', 'The official MACE table lists PBE and R2SCAN MatPES models, both covering 89 elements; the stated license is ASL.'],
    license: 'MACE-MATPES-0: ASL, per MACE documentation.'
  },
  chgnet: {
    title: 'CHGNet 0.3.0 · MPtrj', source: 'https://github.com/CederGroupHub/chgnet/tree/v0.4.2',
    system: ['Materials Project MPtrj 晶体材料；预测能量、力、应力和磁矩。', 'Materials Project MPtrj crystals; predicts energy, forces, stress, and magnetic moments.'],
    pro: ['电荷感知表示并提供磁矩预测；可用于结构优化和磁矩初始化。', 'Charge-informed representation with magnetic-moment prediction; supports relaxation and magnetic-moment initialization.'],
    con: ['训练来自 Materials Project GGA/GGA+U 静态与弛豫轨迹；体系外表现需验证。', 'Training uses Materials Project GGA/GGA+U static and relaxation trajectories; out-of-domain behavior needs validation.'],
    conditions: [matConditions[0], matConditions[1]],
    evidence: ['官方页面称训练数据涵盖超过 1.5M 结构、146k 化合物；默认权重版本为 0.3.0。', 'The official page reports over 1.5M structures and 146k compounds; default checkpoint is 0.3.0.'],
    license: 'Source code: BSD-3-Clause; separate pretrained-weight terms not stated in the official cited page.'
  },
  csp6: {
    title: 'OpenCSP-L6', source: 'https://doi.org/10.1038/s41524-026-02180-0',
    system: ['面向晶体结构预测（CSP）的压力分辨模型。', 'Pressure-resolved model for crystal-structure prediction (CSP).'],
    pro: ['专门采样压力相关结构；输出能量、力和 virial。', 'Uses pressure-aware sampling and predicts energy, forces, and virial.'],
    con: ['面向晶体搜索任务的专项模型，不应默认视为通用分子势。', 'Specialized for crystal-search tasks; should not be assumed to be a general molecular potential.'],
    conditions: ['论文称覆盖环境至高压场景，但此处不将其解释为任意压力保证。', 'The paper describes ambient-to-high-pressure coverage; this is not a guarantee at arbitrary pressure.'],
    evidence: ['OpenCSP 数据含约 1.52M DFT 结构、每晶胞 5–32 原子；模型系列 L6/L12/L24。', 'OpenCSP reports about 1.52M DFT structures with 5–32 atoms per cell; model sizes are L6/L12/L24.'],
    license: 'CC BY 4.0 · Yinan Wang, OpenCSP-models (AI², ID 370)'
  },
  csp12: {
    title: 'OpenCSP-L12', source: 'https://doi.org/10.1038/s41524-026-02180-0',
    system: ['面向晶体结构预测（CSP）的压力分辨模型。', 'Pressure-resolved model for crystal-structure prediction (CSP).'],
    pro: ['专门采样压力相关结构；输出能量、力和 virial。', 'Uses pressure-aware sampling and predicts energy, forces, and virial.'],
    con: ['面向晶体搜索任务的专项模型，不应默认视为通用分子势。', 'Specialized for crystal-search tasks; should not be assumed to be a general molecular potential.'],
    conditions: ['论文称覆盖环境至高压场景，但此处不将其解释为任意压力保证。', 'The paper describes ambient-to-high-pressure coverage; this is not a guarantee at arbitrary pressure.'],
    evidence: ['OpenCSP 数据含约 1.52M DFT 结构、每晶胞 5–32 原子；模型系列 L6/L12/L24。', 'OpenCSP reports about 1.52M DFT structures with 5–32 atoms per cell; model sizes are L6/L12/L24.'],
    license: 'CC BY 4.0 · Yinan Wang, OpenCSP-models (AI², ID 370)'
  },
  csp24: {
    title: 'OpenCSP-L24', source: 'https://doi.org/10.1038/s41524-026-02180-0',
    system: ['面向晶体结构预测（CSP）的压力分辨模型。', 'Pressure-resolved model for crystal-structure prediction (CSP).'],
    pro: ['专门采样压力相关结构；输出能量、力和 virial。', 'Uses pressure-aware sampling and predicts energy, forces, and virial.'],
    con: ['论文指出较大模型需更多内存；面向晶体搜索专项任务。', 'The paper notes higher memory needs for the larger model; it is specialized for crystal-search tasks.'],
    conditions: ['论文称覆盖环境至高压场景，但此处不将其解释为任意压力保证。', 'The paper describes ambient-to-high-pressure coverage; this is not a guarantee at arbitrary pressure.'],
    evidence: ['OpenCSP 数据含约 1.52M DFT 结构、每晶胞 5–32 原子；L24 为系列最大尺寸。', 'OpenCSP reports about 1.52M DFT structures with 5–32 atoms per cell; L24 is the largest variant.'],
    license: 'CC BY 4.0 · Yinan Wang, OpenCSP-models (AI², ID 370)'
  },
  dpa33omat: {
    title: 'DPA-3.3-1M · OMat24 head', source: 'https://huggingface.co/deepmodelingcommunity/DPA-3.3-1M',
    system: ['OpenLAM 多任务模型；选择 OMat24 head 用于无机晶体材料。', 'OpenLAM multitask model; select the OMat24 head for inorganic crystals.'],
    pro: ['共享模型含多个数据集 head；可按任务选择对应 head。', 'A shared model provides multiple dataset heads that can be selected by task.'],
    con: ['必须显式选择 head，并核对该 head 的元素覆盖；不选 head 会报错。', 'A head must be selected and its element coverage checked; inference errors without a head.'],
    conditions: [matConditions[0], matConditions[1]],
    evidence: ['官方 HF 卡列 OMat24 head；DPA-3.3-1M 是 1M 参数模型。', 'The official HF card lists an OMat24 head; DPA-3.3-1M is the 1M-parameter model.'],
    license: 'Checkpoint/model card: CC-BY-4.0.'
  },
  dpa33csp: {
    title: 'DPA-3.3-1M · MPGen_OpenCSP head', source: 'https://huggingface.co/deepmodelingcommunity/DPA-3.3-1M',
    system: ['OpenLAM 多任务模型；MPGen_OpenCSP head 针对 OpenCSP 相关数据。', 'OpenLAM multitask model; the MPGen_OpenCSP head targets OpenCSP-related data.'],
    pro: ['含独立 OpenCSP 相关任务 head，可用于该数据分支推理。', 'Includes a dedicated OpenCSP-related task head for that data branch.'],
    con: ['不是独立 OpenCSP-Lx checkpoint；需显式选 head 并核元素覆盖。', 'This is not a standalone OpenCSP-Lx checkpoint; select the head and verify element coverage.'],
    conditions: [matConditions[0], matConditions[1]],
    evidence: ['官方卡列 MPGen_OpenCSP 分支；模型为 OpenLAM v2 多任务训练，未给出统一压力保证。', 'The official card lists the MPGen_OpenCSP branch; the model uses OpenLAM v2 multitask training and states no uniform pressure guarantee.'],
    license: 'Checkpoint/model card: CC-BY-4.0.'
  },
  dpa32omat: {
    title: 'DPA-3.2-5M · OMat24 head', source: 'https://huggingface.co/deepmodelingcommunity/DPA-3.2-5M',
    system: ['OpenLAM v2 多任务模型；选择 OMat24 head 用于无机晶体材料。', 'OpenLAM v2 multitask model; select the OMat24 head for inorganic crystals.'],
    pro: ['比 DPA-3.3-1M 更深更大；共享模型含多个可选数据集 head。', 'Deeper and larger than DPA-3.3-1M; shared model includes multiple dataset heads.'],
    con: ['必须选定 head 并核对元素覆盖；较大模型有更高计算资源需求。', 'Select a head and verify element coverage; the larger model needs more compute resources.'],
    conditions: [matConditions[0], matConditions[1]],
    evidence: ['官方卡列 OMat24 head；5M、24 层；训练集包含 OpenLAM v2 多任务数据。', 'Official card lists the OMat24 head; 5M parameters and 24 layers; trained on OpenLAM v2 multitask data.'],
    license: 'Checkpoint/model card: CC-BY-4.0.'
  },
  dpa32csp: {
    title: 'DPA-3.2-5M · MPGen_OpenCSP head', source: 'https://huggingface.co/deepmodelingcommunity/DPA-3.2-5M',
    system: ['OpenLAM v2 多任务模型；MPGen_OpenCSP head 用于 OpenCSP 相关分支。', 'OpenLAM v2 multitask model; the MPGen_OpenCSP head is for the OpenCSP-related branch.'],
    pro: ['DPA-3.2 训练加入 OpenCSP 数据以加强高压无机材料覆盖。', 'DPA-3.2 added OpenCSP data to improve coverage of high-pressure inorganic materials.'],
    con: ['该 head 不等同独立 OpenCSP-L6/L12/L24；需检查元素和任务范围。', 'This head is not equivalent to standalone OpenCSP-L6/L12/L24; check element and task coverage.'],
    conditions: ['训练加入 OpenCSP 高压数据；没有统一适用压力保证。', 'Training includes OpenCSP high-pressure data; no uniform applicable-pressure guarantee is stated.'],
    evidence: ['官方卡称 DPA-3.2 加入 OpenCSP 训练集；需显式选择 MPGen_OpenCSP head。', 'The official card says DPA-3.2 added OpenCSP training data; select MPGen_OpenCSP explicitly.'],
    license: 'Checkpoint/model card: CC-BY-4.0.'
  }
};

// Selection notes are deliberately about evidence coverage and relative model
// size, not a predicted error score. A matching facet means the cited training
// or task scope is relevant; it never certifies accuracy for a new structure.
const aligned = ['训练集或任务定义直接对应此方向；目标体系仍需参考计算抽查。', 'The training set or task definition directly matches this direction; check target structures against a reference.'];
const unbenchmarked = ['没有可比的本机基准；实际耗时取决于硬件、结构和批量。', 'No comparable local benchmark is available; runtime depends on hardware, structure, and batch size.'];

export const potentialGuidance = {
  nep89: {facets:['bulk','molecule'], fit:['89 元素无机与有机原子体系；范围宽，但逐体系表现需验证。','89-element inorganic and organic atomistic scope; broad coverage, but validate each target system.'], cost:['轻量；本机内核为紧凑 NEP，适合先做较快筛查。','Lower cost; the local compact NEP kernel is suited to quick screening.']},
  mattersim: {facets:['bulk','molecule','high-pressure'], fit:['材料与分子测试均有记录；模型卡指出有机聚合物准确性较低。','The model card reports materials and molecular tests, and notes lower accuracy for organic polymers.'], cost:['MatterSim 家族较小版本；模型卡称其比 5M 快。','Smaller MatterSim variant; the model card describes it as faster than 5M.']},
  ms5: {facets:['bulk','molecule','high-pressure'], fit:['材料与分子测试均有记录；模型卡指出有机聚合物准确性较低。','The model card reports materials and molecular tests, and notes lower accuracy for organic polymers.'], cost:['家族较大版本；模型卡列出的测试集上总体误差较低，通常需要更多计算。','Larger family variant; the model card reports lower errors on its listed test sets, and it generally needs more compute.']},
  tugamp: {facets:['bulk'], fit:['微调数据来自 MPtrj 与 Alexandria，适合作为相近材料数据域的候选。','Fine-tuned on MPtrj and Alexandria; a candidate for related materials-data domains.'], cost:unbenchmarked},
  tuga3d: {facets:['bulk'], fit:['以 MatPES 三维体相晶体数据微调，与体相晶体任务相符。','Fine-tuned on MatPES 3D bulk crystals, matching bulk-crystal tasks.'], cost:unbenchmarked},
  tuga: {facets:['bulk','molecule','lowdim','high-pressure'], fit:['MatPES 全集含 0D–3D 与高压数据，覆盖较宽；不保证每种化学环境。','Full MatPES includes 0D–3D and high-pressure data; broad scope does not guarantee every chemistry.'], cost:unbenchmarked},
  orbmpa: {facets:['bulk'], fit:['训练数据为 MPtrj 与 Alexandria；选择与该材料数据域接近的任务。','Trained on MPtrj and Alexandria; choose tasks close to this materials-data domain.'], cost:['较高；保守模型通过能量导数求力和应力。','Higher cost; the conservative model derives forces and stress from energy.']},
  orbomat: {facets:['bulk'], fit:['训练数据为 OMat24；选择与该材料数据域接近的任务。','Trained on OMat24; choose tasks close to this materials-data domain.'], cost:['较高；保守模型通过能量导数求力和应力。','Higher cost; the conservative model derives forces and stress from energy.']},
  orbmol: {facets:['molecule'], fit:aligned, cost:['较高；保守模型通过能量导数求力和应力。','Higher cost; the conservative model derives forces and stress from energy.']},
  macempa: {facets:['bulk','high-pressure'], fit:['MPTrj 与 sAlex 材料数据，PBE+U 参考；注意与目标参考理论是否一致。','MPTrj and sAlex materials data with PBE+U references; check theory-level alignment.'], cost:unbenchmarked},
  macemp: {facets:['bulk'], fit:['MPTrj 训练的材料模型；目标材料和性质仍需单独验证。','Materials model trained on MPTrj; validate the target material and property.'], cost:['MACE-MP 系列 small 尺寸；相对同系列更大尺寸可先评估。','Small size in the MACE-MP family; assess it before larger variants in the same family.']},
  maceomat: {facets:['bulk'], fit:['OMat24 材料数据，官方文档也列出声子应用。','OMat24 materials data; official documentation also lists phonon applications.'], cost:['MACE-OMAT 系列 small 尺寸；相对 medium 规模较小。','Small size in the MACE-OMAT family; smaller than medium.']},
  macematpes: {facets:['bulk'], fit:['MatPES-PBE 参考数据；不要与 R2SCAN 参考能量直接混用。','MatPES-PBE reference data; do not mix directly with R2SCAN reference energies.'], cost:unbenchmarked},
  chgnet: {facets:['bulk'], fit:['Materials Project GGA/GGA+U 晶体轨迹；体系外行为需验证。','Materials Project GGA/GGA+U crystal trajectories; validate out-of-domain behavior.'], cost:unbenchmarked},
  csp6: {facets:['bulk','crystal-search','high-pressure'], fit:['OpenCSP 压力分辨晶体搜索任务；不是通用分子势。','OpenCSP pressure-resolved crystal-search task; not a general molecular potential.'], cost:['OpenCSP L 系列较小版本；本机支持上限为 128 原子。','Smaller OpenCSP L variant; local limit is 128 atoms.']},
  csp12: {facets:['bulk','crystal-search','high-pressure'], fit:['OpenCSP 压力分辨晶体搜索任务；不是通用分子势。','OpenCSP pressure-resolved crystal-search task; not a general molecular potential.'], cost:['OpenCSP L 系列中间尺寸；本机支持上限为 128 原子。','Mid-size OpenCSP L variant; local limit is 128 atoms.']},
  csp24: {facets:['bulk','crystal-search','high-pressure'], fit:['OpenCSP 压力分辨晶体搜索任务；不是通用分子势。','OpenCSP pressure-resolved crystal-search task; not a general molecular potential.'], cost:['OpenCSP L 系列最大尺寸，论文提示大模型需要更多内存；本机支持上限为 128 原子。','Largest OpenCSP L variant; the paper notes larger models need more memory. Local limit is 128 atoms.']},
  dpa33omat: {facets:['bulk'], fit:['OMat24 数据集 head；适合作为相近无机晶体数据域的候选。','OMat24 dataset head; a candidate for related inorganic-crystal domains.'], cost:['1M 参数；相对 5M 版本规模较小。','1M parameters; smaller than the 5M variant.']},
  dpa33csp: {facets:['bulk','crystal-search'], fit:['MPGen_OpenCSP head；这是多任务模型分支，不是独立 OpenCSP-Lx。','MPGen_OpenCSP head; this is a multitask branch, not a standalone OpenCSP-Lx model.'], cost:['1M 参数；相对 5M 版本规模较小。','1M parameters; smaller than the 5M variant.']},
  dpa32omat: {facets:['bulk'], fit:['OMat24 数据集 head；适合作为相近无机晶体数据域的候选。','OMat24 dataset head; a candidate for related inorganic-crystal domains.'], cost:['5M 参数、24 层；比 DPA-3.3-1M 需要更多资源。','5M parameters and 24 layers; needs more resources than DPA-3.3-1M.']},
  dpa32csp: {facets:['bulk','crystal-search','high-pressure'], fit:['MPGen_OpenCSP head 的训练加入 OpenCSP 数据；仍需核对元素和具体任务。','Training for the MPGen_OpenCSP head includes OpenCSP data; check elements and the exact task.'], cost:['5M 参数、24 层；比 DPA-3.3-1M 需要更多资源。','5M parameters and 24 layers; needs more resources than DPA-3.3-1M.']}
};

export const potentialGuideFilters = [
  {id:'bulk', label:['体相材料','Bulk materials']},
  {id:'lowdim', label:['低维结构','Low-dimensional']},
  {id:'molecule', label:['分子与团簇','Molecules & clusters']},
  {id:'crystal-search', label:['晶体搜索','Crystal search']},
  {id:'high-pressure', label:['高压相关范围','High-pressure scope']}
];

export const potentialMatchesDirection = (id, direction='all') =>
  direction === 'all' || !!potentialGuidance[id]?.facets.includes(direction);
