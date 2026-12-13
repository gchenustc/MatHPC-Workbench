import {setNote,prettyNumber} from './research-ui.mjs';
import {mountViewport} from './visual/viewport.mjs';
import {findBonds} from './visual/bonds.mjs';
import {sameGeometry} from './spectra-geometry.mjs';

export function resultMessage(ui,error){
    const {tr,text}=ui;
    const msg={
        cohpGroup:tr('只可对唯一编号的总键曲线做批量统计。','Group analysis requires distinct total bond records.'),
        cohpIds:tr('请填写存在的总键编号，支持列表或范围。','Use existing total bond IDs, as lists or ranges.'),
        cohpEmpty:tr('筛选后没有键，请调整组','No bonds match group'),
        cohpExclusive:tr('排除交集后组内无键，请调整组','No bonds remain after excluding shared bonds from group'),
        cohpSiteRule:tr('指定两端或单端条件时，请填写原子编号。','Supply sites for the both or exactly-one endpoint test.'),
        cohpSiteLimit:tr('选区过长，请使用连续编号范围。字符上限','Selection too long. Use ranges. Character limit'),
        cohpBin:tr('键长分段宽度应在 0.00001–10000 Å 之间。','Use a bin width between 0.00001 and 10000 Å.'),
        cohpRepeat:tr('相同周期键的记录在几何或曲线上不一致。请核对文件，或明确选择按记录统计。键号','Records for the same periodic bond disagree. Check geometry and spectra or count records explicitly. Bond'),
        elasticMissing:tr('未找到完整的三维弹性表。请检查 OUTCAR 中的 TOTAL ELASTIC MODULI，或改用 6 × 6 刚度矩阵。','No 3D elastic block. Check OUTCAR for TOTAL ELASTIC MODULI or provide a 6 × 6 stiffness matrix.'),
        elasticOrder:tr('方向标签缺失或重复。请提供 XX、YY、ZZ、YZ、XZ、XY 各一次。','Missing or duplicate direction. Supply XX, YY, ZZ, YZ, XZ and XY once each.'),
        elasticRow:tr('刚度表不完整。每行需六个有限数值，共六行。','Incomplete stiffness table. Supply six rows of six finite numbers.'),
        elasticUnit:tr('单位缺失、冲突或不适用。请核对 GPa 或 kbar。','Missing, inconsistent or unsupported units. Check GPa or kbar.'),
        elasticLimit:tr('弹性表超过 1000 张，请按运行段拆分。','More than 1,000 elastic blocks. Split the runs.'),
        elasticScale:tr('无法可靠求逆，请核对刚度矩阵和单位。','Cannot invert reliably. Check the stiffness and units.'),
        elasticVector:tr('请填写两个非零且相互垂直的三分量笛卡尔方向。','Enter two perpendicular, nonzero Cartesian vectors with three components each.'),
        partialFolder:tr('目录列表不完整，无法检查重复文件或轨道中心修正。请将同次计算所需的文件放入较小的目录。','Incomplete folder listing. Group the inputs of this run in a smaller folder to check duplicates and orbital shifts.'),
        matrixSize:tr('矩阵或网格过大。请缩小网格、路径点数或超胞。','Matrix or mesh too large. Reduce grid, path samples or supercell.'),
        mesh:tr('请输三个正整数。','Enter three positive integers.'),
        eigen:tr('矩阵未收敛。请检查输入。','Eigensolver did not converge. Check the input.'),
        skewCell:tr('晶胞过于倾斜，请先约化晶格。','Cell too skewed. Reduce the lattice first.'),
        mdElectronic:tr('检测到分子动力学。请对目标帧做静态自洽计算后分析。','MD detected. Use a static self-consistent calculation of the desired frame.'),
        occupationMismatch:tr('PROCAR 和 EIGENVAL 的占据数不匹配，请核对计算步和自旋设置。','Occupations disagree between PROCAR and EIGENVAL. Check run and spin treatment.'),
        confirmSpin:tr('请提供 INCAR 或确认单通道是普通还是非共线计算，以便正确计数。','Provide INCAR or specify scalar versus spinor before counting single-channel states.'),
        kWeights:tr('缺少匹配的带权网格。请使用同次静态自洽计算的 Γ 或 Monkhorst–Pack 自动 KPOINTS 和本征值。','No matching weighted grid. Use an automatic Γ or Monkhorst–Pack KPOINTS and eigenvalues from the same static run.'),
        pathBasis:tr('当前晶格与内置示例不符，请输入路径或读入 KPATH.in。','No example for this lattice metric. Enter points or import KPATH.in.'),
        pathMismatch:tr('无法逐点匹配能带路径。请检查线模式 KPOINTS、晶胞、坐标和采样数。','Path mismatch. Check line-mode KPOINTS, lattice basis, coordinates and sample count.'),
        elementFilter:tr('结构中未找到元素','Element missing in the structure'),
        missingProjection:tr('缺少原子投影数据。请关闭投影或选择包含逐原子数据的文件。','Site projections missing. Disable projections or choose a file containing site data.'),
        projectionSize:tr('投影数据量过大。可只读取合计或某个壳层。','Large projection set. Read totals only or a single shell.'),
        kpath:tr('需要倒易分数坐标和成对路径端点。','Expected pairs of path endpoints in fractional reciprocal coordinates.'),
        direction:tr('方向向量不能为零。','A nonzero direction is required.'),
        broadening:tr('核对展宽，能量步长应小于展宽。','Use a positive width and a finer sampling step.'),
        mass:tr('缺少有效元素或原子质量。','A site lacks a recognized species or mass.'),
        displacements:tr('核对位移编号、方向、个数和大小。仅支持单原子有限位移。','Check indices, counts and displacement vectors. Single-site displacements only.'),
        forceCount:tr('力常数矩阵大小或原子编号与超胞不符。','Force constant dimensions or labels differ from the supercell.'),
        forceRank:tr('位移不足以确定三个方向。补齐位移或核实对称性。原子','Displacements do not span three directions. Check symmetry or add forces for site'),
        superMap:tr('超胞和原胞无法按元素、质量和位置一一匹配。','Cell sites, masses or translations do not match.'),
        forceFile:tr('编号缺失或重复。每组只保留一份 vasprun.xml。','Missing or duplicate index. Provide one vasprun.xml for each displacement.'),
        forceXml:tr('静态力文件格式不符或记录缺失。','Static-force XML missing or malformed.'),
        forceStatic:tr('需要单次完整静态计算。不要拼接或弛豫位移。','A complete single static run is required. Avoid joined or relaxed displacements.'),
        forceCell:tr('输出晶胞已变化。','Output lattice changed.'),
        forcePosition:tr('原子位置与编号位移不符。','Coordinates differ from the numbered displacement.'),
        forceScf:tr('电子步收敛证据不足，请检查 NELM、EDIFF 与电子能量变化。','SCF convergence unverified. Check NELM, EDIFF and electronic energy changes.'),
        forceSignature:tr('位移任务的计算参数、k 点或赝势记录不一致。','Calculation settings, k points or potential records differ across displacements.'),
        bornCount:tr('请提供介电张量和按原胞顺序列出的全部玻恩有效电荷张量。所需原子数','Provide the dielectric tensor and explicit Born tensors for all primitive sites. Site count'),
        bornEps:tr('请核对介电张量的对称性与正定性。','Check that the dielectric matrix is symmetric and positive definite.'),
        fullMesh:tr('需要完整网格和正确的 q 点权重。','Provide a complete mesh and consistent q weights.'),
        meshSites:tr('网格含重复或偏离网格的 q 点。请核对周期等价点与网格偏移，避免重复积分。','Duplicate or off-grid q points. Check periodic copies and the mesh shift before integrating.'),
        projectedMesh:tr('分原子 DOS 需要全网格本征向量或内部计算的向量。','Site DOS needs full-mesh eigenvectors or vectors computed in this workbench.'),
        noModes:tr('频率截断后无正频模式。','No positive modes remain above the cutoff.'),
        phononInput:tr('声子输入不完整或格式不支持。','Incomplete or unsupported phonon input.'),
        volumeSeries:tr('至少需要五个不同体积，e-v.dat 与结构、热力学文件必须一一对应。','Provide at least five distinct volumes, one matching structure and thermal table per e-v.dat row.'),
        composition:tr('结构组成不一致。','Chemical compositions differ.'),
        volumePair:tr('核对结构体积、原子数和热力学文件。','Verify cell volumes, atom counts and thermal tables.'),
        eos:tr('状态方程拟合失败，请扩大体积采样并检查能量。','Equation of state fit failed. Widen the volume range and check energies.'),
        qhaEdge:tr('最低点到达采样边界，已停止外推。请扩充体积范围。','Minimum reached the sampled boundary. Extend the volume range before fitting.'),
        numeric:tr('数值无效或溢出。请核对行','Invalid or overflowing value. Check line'),
        integer:tr('计数、编号或平移向量无效，行','Invalid count, index or translation on line'),
        size:tr('超出本机解析上限。请按计算段或投影对象拆分文件。','File exceeds local limits. Split it by calculation or projection.'),
        exportLimit:tr('导出内容过大。请减少选中的曲线或范围。','Export too large. Select fewer curves or narrow the range.'),
        text:tr('请选择非空的 UTF-8 文本。','Choose non-empty UTF-8 text.'),
        gzip:tr('无法解压。请检查 gzip 文件是否完整。','Could not decompress. Check the gzip file for truncation.'),
        worker:tr('读取线程意外退出。请减少数据量后重试。','Reader stopped. Try a smaller file.'),
        busy:tr('正在读取上一组曲线。','Reading the previous set of curves.'),
        line:tr('单行过长，行','Record too long on line'),
        width:tr('数据列数发生变化或与表头不符，行','Column count changed or differs from the header on line'),
        unit:tr('单位无法识别，请核对原文件','Check the unrecognized unit in the source'),
        duplicate:tr('重复记录或拼接文件，请分段打开。位置','Repeated record or concatenated file. Split the runs. Location'),
        truncated:tr('表格不完整，数量、列或最后一行缺失。请等输出完成。','Incomplete table, count or final row. Wait for output to finish.'),
        trailing:tr('发现额外的计算段。请分开读取。','Additional run detected. Open each separately.'),
        thermal:tr('未找到完整的 thermal_properties 数值表。','Expected a complete thermal_properties table.'),
        temperature:tr('温度必须非负且严格递增。检查记录','Temperatures must be nonnegative and increasing. Check row'),
        modeCount:tr('积分模式数大于总模式数。','Integrated mode count exceeds total.'),
        qhaType:tr('请保留 Phonopy QHA 标准输出文件名以确定单位。','Use the original Phonopy QHA output name to identify units.'),
        volume:tr('体积必须大于零。','Volume must be positive.'),
        normalization:tr('请核对原子数和每胞化学式单元数。','Check atom count and formula units per cell.'),
        tempGrid:tr('温度网格不同。可对照曲线，请分别导出。','Temperature grids differ. Compare on screen and export separately.'),
        cohpSite:tr('键端点、轨道或键长不完整，行','Invalid endpoints, orbital or distance on line'),
        cohpHeader:tr('未识别 COHPCAR 的键说明，行','Unrecognized COHPCAR descriptor on line'),
        hrRow:tr('矩阵中的晶格平移、轨道编号或简并度不完整。','Invalid Hamiltonian translation, orbital index or degeneracy.'),
        hrEmpty:tr('哈密顿量没有非零矩阵元。','The Hamiltonian has no nonzero entries.'),
        hrAdjoint:tr('相反平移的矩阵不满足厄米共轭关系。请核对矩阵与位移表。','Opposite translations are not Hermitian conjugates. Check the matrix and image shifts.'),
        wsPair:tr('轨道位移表与矩阵不匹配。','The orbital shift table does not match the Hamiltonian.'),
        wsMissing:tr('需要同前缀的 _wsvec.dat 修正轨道中心。','A matching _wsvec.dat is required for center corrections.'),
        wsFolded:tr('简并权重的预处理标志与矩阵不一致。','Conflicting degeneracy pre-weighting flags.'),
        wfSpin:tr('两个自旋通道需要不同的文件和相同维度的矩阵。','Provide distinct files of the same matrix size for the two spins.'),
        wfFile:tr('请选择与矩阵匹配的 _centres.xyz 文件，X 行数应等于轨道数。','Choose a matching _centres.xyz with one X line per orbital.'),
        wfSites:tr('请按轨道顺序填写原子编号。需要的轨道数或无效项','Enter site numbers in orbital order. Expected size or invalid entry'),
        noHopping:tr('没有匹配的非零跨位点矩阵元，请检查映射、筛选和键长上限。','No nonzero intersite hopping. Check the mapping, site filter and cutoff.'),
        cohpType:tr('这里需要 COHP。COOP 与 COBI 的定义不同。','Expected COHP. COOP and COBI have different definitions.'),
        cohpOrbital:tr('轨道项无法对应到总键，行','An orbital cannot be paired with a total bond on line'),
        icoHeader:tr('请选择 LOBSTER 的 ICOHPLIST 键表。','Select a LOBSTER ICOHPLIST table.'),
        spin:tr('自旋通道不完整或两个自旋的键不一致。','Incomplete or mismatched spin channels.'),
        pairFiles:tr('键编号、端点、长度或自旋数不一致。请核对两份文件。','Bond labels, sites, lengths or spin counts disagree. Check both files.'),
        fermiMismatch:tr('费米面处积分列与键表不符。请核对键号','Integral at the Fermi level disagrees with the bond list. Check bond'),
        quality:tr('未识别 lobsterout 投影信息。','No LOBSTER projection log found.'),
        noTranslation:tr('文件没有平移向量，不能唯一定位周期键。可继续查看数值。','No translations. Periodic bonds cannot be located uniquely. Numeric data remain available.'),
        bondDistance:tr('结构重算的键长与结果不符，已停用定位。键号','Bond lengths disagree with this structure. Linking disabled for bond'),
        siteOrder:tr('元素或原子编号不匹配，请核对输入顺序。','Elements or site indices differ. Verify input order.'),
        geometry:tr('需要有晶胞和已知元素的 Å 坐标。','A cell and identified sites in Å are required.'),
        largeFrame:tr('参考结构超过 40,000 个原子，仅显示曲线。','Reference exceeds 40,000 atoms. Plot only.'),
        missingCurve:tr('所选键的曲线未加载。','The selected bond curve is not loaded.'),
        vkType:tr('请选择能带或态密度文件。','Choose a band or DOS file.'),
        bandFormat:tr('无法确定数据列的含义。请选择分带、投影或宽表。','Ambiguous columns. Choose segmented, projected or wide format.'),
        bandIndex:tr('带编号或路径分段不完整。','Missing band index or path segment.'),
        pathGrid:tr('同一带内路径方向突变，请检查带编号。','Path reverses within a band. Check band indices.'),
        energyGrid:tr('能量网格重复或逆序。请检查文件是否拼接。','Repeated or reversed energy grid. Check for joined runs.'),
        headerChange:tr('表头中途变化，请拆分文件。','Header changed. Split the file.'),
        labelRange:tr('KLABELS 路径端点不匹配，已沿用数值坐标。','KLABELS endpoints differ. Numeric ticks retained.'),
        labels:tr('KLABELS 标签或位置无效。','Invalid KLABELS labels or coordinates.'),
        fermi:tr('原始绝对能量需要填写费米能 (eV)。','Enter the Fermi energy (eV) for absolute input energies.'),
        orbital:tr('请核对轨道列。','Check orbital columns.'),
        updateWindow:tr('请先更新区间积分。','Update the energy window first.'),
        noRows:tr('没有符合条件的数据。请调整筛选。','No matching data. Adjust the filter.'),
        limits:tr('请检查上下限和输入数值。','Check numbers and limits.'),
        sites:tr('原子编号从 1 开始，可输入 1,3-6。','Site indices start at 1. Example 1,3-6.'),
        selectFile:tr('请选择要读取的文件。','Select a file to read.'),
        inactive:tr('工作区已切换，请重新打开。','Workspace changed. Reopen the analysis.'),
        different:tr('只有同类结果可以叠加。','Choose results of the same type to overlay.'),
        overlay:tr('两份数据的路径、自旋或轨道定义不同，无法自动叠加。','Paths, spin or orbital definitions differ. Cannot overlay automatically.'),
        plotLimit:tr('显示数据过多，请缩小能带或列范围。','Too many points. Narrow the band or column range.')
    };
    const v=msg[error?.problem];
    return v?v+(error.detail?' · '+error.detail:''):text(error?.message||String(error));
}

export function resultScene(ctx){
    const {ui,side,signal,host,frame,geometryName,status}=ctx;
    const {el,tr,ref,row,btn}=ui;
    const card=el('section','rs-card sp-structure');
    const canvas=ref(el('canvas','swb-canvas sp-canvas'),'sp-canvas');
    canvas.tabIndex=0;canvas.setAttribute('aria-label',tr('三维结构，拖动旋转，滚轮缩放。','3D structure. Drag to rotate, scroll to zoom.'));
    const hint=ref(el('p','rs-sub'),'sp-position');
    const go=btn(tr('在工作台标出','Mark in workbench'),'sp-mark',()=>{
        if(!mark||!matches())return status(tr('工作副本已变化，请重新载入。','Working copy changed. Reload before marking.'),true);
        try{host.mark(mark);ctx.panel.close();}catch(e){status(resultMessage(ui,e),true);}
    },'plain');
    const matches=()=>host&&sameGeometry(frame,host.frame());
    let viewport,owners,mark,seen=false,onAtom,onBond,defaultBonds;
    const head=row(el('h3','',tr('结构联动','Linked structure')),
        btn(tr('适应窗口','Fit'),'sp-fit',()=>viewport?.fit(),'plain'),go);
    const label=el('p','rs-sub',geometryName);
    card.append(head,canvas,label,hint);go.hidden=card.hidden=true;
    side.prepend(card);
    function clear(){
        card.hidden=true;viewport?.dispose();viewport=undefined;seen=false;mark=null;
    }
    signal.addEventListener('abort',clear,{once:true});
    function show({scene,indices=new Set(),note='',focus,onPick,onBondPick,fit=false}={}){
        if(!frame)return;
        if(!scene&&!defaultBonds){
            try{defaultBonds=findBonds(frame,new Map(),false).bonds;}catch{defaultBonds=[];}
        }
        owners=scene?.owners;onAtom=onPick;onBond=onBondPick;mark=focus;
        go.hidden=!(focus&&matches());
        card.hidden=false;setNote(hint,note);
        if(!viewport)viewport=mountViewport(canvas,{
            onPick:i=>{if(i>=0)onAtom?.(owners?.[i]??i);},
            onBondPick:b=>{if(b.resultId)onBond?.(b.resultId);},
            onUnavailable:()=>status(tr('三维画布不可用，数据仍可导出。','3D canvas unavailable. Data export is still available.'),true)
        });
        viewport.update(scene?.frame||frame,-1,[],{angstrom:true,units:'Å',bonds:defaultBonds||[],
            selectionHighlight:indices,renderMode:'ball-stick',projection:'orthographic',
            lighting:{material:'satin',intensity:.85,direction:'left'},...scene?.options});
        if(!seen||fit)viewport.fit();
        seen=true;
    }
    return {show,clear};
}
export function valuesTable(ui,items,key='sp-values'){
    const {el,ref}=ui,box=ref(el('dl','sp-values'),key);
    for(const [name,value] of items)box.append(el('dt','',name),el('dd','',value));
    return box;
}
export function infoFold(ui,title,...notes){
    const d=ui.el('details','sp-guide');
    d.append(ui.el('summary','',title),...notes.map(s=>typeof s==='string'?ui.el('p','rs-sub',s):s));
    return d;
}
export function referenceNote(ui,frame){
    return frame?ui.tr('显示参考晶胞。','Reference cell shown.'):ui.tr('如需查看结构，请在数据来源中选择对应的 POSCAR。','Select the matching POSCAR in Sources for a structure preview.');
}
export const fmt=v=>prettyNumber(v,7);

export function dataTable(ui,key,headings,rows){
    const {el,ref}=ui,box=ref(el('div','sp-table sp-data'),key);
    const table=el('table'),head=el('thead'),tr=el('tr'),body=el('tbody');
    for(const heading of headings)tr.append(el('th','',heading));
    head.append(tr);
    for(const values of rows){
        const row=el('tr');
        for(const value of values)row.append(el('td','',value));
        body.append(row);
    }
    table.append(head,body);box.append(table);
    return box;
}
