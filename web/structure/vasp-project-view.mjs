import {mountOperationPreflight} from './operation-preflight.mjs';
import {vaspDefaults,vaspJobs,vaspVersions,vaspFeatureJobs,speciesPlan,potcarInfo,buildVaspProject,reviewPotentials} from './vasp-project.mjs';
import {researchUI,setNote} from './research-ui.mjs';
import {readScienceFile} from './science-file.mjs';
import * as sharedGuide from './input-guide.mjs';
import {bindCompatibilityTip,mountInputGuide,inputLessons} from './input-guide.mjs';
import {vaspExtraLessons,vaspOutputGuide} from './vasp-lessons.mjs';

export function showVaspProject({doc,api,frame,basis,source,precision,allowPotentialRead=true}){
    const ui=researchUI(doc),{dialog,el,btn,row,tr,ref,field,input,select,text}=ui;
    const {panel,main,actions,signal}=dialog('sc-vasp',tr('生成 VASP 输入','VASP input generator'),'');
    const subtitle=panel.querySelector('.rs-heading .rs-sub');
    const describe=version=>{subtitle.textContent='VASP '+version+' · '+source+' · '+frame.atoms.length+tr(' 个原子',' atoms');};
    const jobs=[tr('静态自洽','Static SCF'),tr('原子位置优化','Relax positions'),tr('变胞与外压优化','Relax cell at pressure'),
        tr('分子动力学 · NVT','Molecular dynamics · NVT'),tr('分子动力学 · NVE','Molecular dynamics · NVE'),
        tr('态密度 · DOS','Density of states'),tr('非自洽能带','Non-SCF bands'),tr('有限差分 · Γ 点声子','Finite differences · Γ phonons')];
    const msg={
        symmetryMode:tr('ISYM 须为 −1、0、1、2 或 3。','Choose ISYM −1, 0, 1, 2 or 3.'),
        symmetryTolerance:tr('禁用空间对称性时，请留空容差并移除附加项 SYMPREC。','When spatial symmetry is disabled, omit the tolerance and remove extra SYMPREC.'),
        restartTag:tr('附加 ISTART 须为 0、1、2 或 3 中的整数。','Extra ISTART must be the integer 0, 1, 2 or 3.'),
        phononAxes:tr('原子的晶格自由方向不能准确写成笛卡尔 Hessian 分量，请在结构中核对约束。原子行','The lattice free directions cannot be represented as Cartesian Hessian components. Check the constraints on atom'),
        phononNoDirections:tr('没有可位移的分量。请在结构中解冻至少一个方向。','No direction can move. Free at least one direction in the structure.'),
        phononStencil:tr('差分模板只支持 1、2 或 4 个位移。','Choose 1, 2 or 4 displacements for this stencil.'),
        phononOneSided:tr('NFREE = 1 是单边差分，官方不推荐。请与中心差分交叉核对。','NFREE = 1 is one-sided and discouraged. Cross-check against central differences.'),
        phononSymmetry:tr('此不等价位移预设需要保留空间对称性。请移除附加的禁用或无效 ISYM，或选择 IBRION = 5。','This inequivalent-displacement preset needs spatial symmetry. Remove extra disabled or invalid ISYM or select IBRION = 5.'),
        phononMapped:tr('为 IBRION = 5 将原晶格约束重排为等价的笛卡尔自由分量。','Mapped lattice constraints to equivalent Cartesian degrees of freedom for IBRION = 5.'),
        plusUTable:tr('每个 POSCAR 元素须有一行，指定不加 U 或 s/p/d/f 轨道。','Choose Off or an s/p/d/f channel for each POSCAR species.'),
        uInactive:tr('请至少指定一个需要校正的轨道，或关闭 DFT+U。','Choose at least one orbital or turn off DFT+U.'),
        uStrength:tr('本模板要求正的有效 U − J，单位为 eV。','This preset requires a positive U − J in eV.'),
        slabCharge:tr('中性薄层预设不与手动电子数或单极修正混用。','The neutral-slab preset excludes a manual electron count or monopole correction.'),
        slabAxis:tr('所选薄层法向必须垂直于另两个晶格矢量。','The slab normal must be orthogonal to both other lattice vectors.'),
        slabCenter:tr('请填写 [0,1) 内的分数坐标。','Enter fractional coordinates in [0,1).'),
        locpotConflict:tr('两种局域势写入同一个 LOCPOT，请只选一种。','Both potentials target LOCPOT. Request only one.'),
        baderCharge:tr('Bader 准备需在「自旋与输出」启用电荷密度。','For Bader preparation enable charge output in Spin and output.'),
        baderH5:tr('Bader 预设只支持明确的传统 CHGCAR 输出，请核对附加格式设置。','Bader preparation here needs unambiguous legacy CHGCAR output. Check Extra tags.'),
        elfSplit:tr('请在附加项中只保留一种能带并行参数。','Keep only one band-parallel setting under Extra tags.'),
        elfGroups:tr('本模板的电子局域函数使用单个 k 点并行组。','ELF here uses a single k-point group.'),
        optBroadening:tr('光谱同时有 SIGMA 和 CSHIFT 展宽。若只需洛伦兹展宽，先减小 SIGMA 并复核。',
            'Both SIGMA and CSHIFT broaden this spectrum. For mostly Lorentzian broadening, reduce SIGMA and recheck.'),
        responseTask:tr('此流程仅用于固定几何的「静态自洽」预设。','Use this workflow in Static SCF at fixed geometry.'),
        responseConflict:tr('这些流程请分开生成、分开运行。','Generate and run these workflows separately.'),
        responseExtra:tr('请删除冲突的附加标签，本流程会生成所需标签。','Remove the conflicting Extra tag. The workflow supplies the tags it needs.'),
        responseSeed:tr('请将电子初态设为「沿用模板」，避免覆盖此流程的初始化。','Set Electronic seed to Preset so it does not override this workflow.'),
        parchgBands:tr('填 1–9999 的正整数能带编号，用空格或逗号隔开，不可重复，最多 256 个。','Enter up to 256 distinct band indices (1–9999), separated by spaces or commas.'),
        parchgLimit:tr('所选编号超过附加项 NBANDS。请与源计算的实际能带核对。','A selected index exceeds NBANDS in Extra tags. Check the actual bands from the source run.'),
        waveMatched:tr('请先核对手头的收敛 WAVECAR 和源输入。工作台不读取、不核验此文件。','First verify your converged WAVECAR and source inputs. Workbench does not read or validate it.'),
        bulkGap:tr('只支持原结构已知三维周期、已核实带隙的中性非磁性体相。此流程不从结构推断带隙。','Use only a neutral, nonmagnetic bulk crystal with known 3D periodicity and a verified gap. The workflow does not infer a gap.'),
        dfptSpin:tr('此保守模板仅用非自旋极化设置。','This conservative preset uses unpolarized spin only.'),
        dfptSmear:tr('本模板要求高斯占据。使用窄 SIGMA 并根据实际带隙核对占据。','This preset uses Gaussian occupations. Choose a small SIGMA and check occupations against the actual gap.'),
        dfptExtra:tr('静态 DFPT 仅接受已核对的附加标签；请删除此项。','Static DFPT accepts only reviewed Extra tags. Remove this tag.'),
        dfptFunctional:tr('此模板限常规 PAW LDA/PBE/PBEsol，不支持额外色散、杂化、meta-GGA 或 DFT+U。','This preset is limited to conventional PAW LDA/PBE/PBEsol, without dispersion, hybrids, meta-GGA, or DFT+U.'),
        dfptAlgorithm:tr('此前置自洽仅用默认或 Normal 算法。','Use the default or Normal for the ground-state SCF step.'),
        dfptParallel:tr('此模板不改变能带或 k 点并行拆分。请留空或用 1。','This preset does not split bands or k points across groups. Omit the setting or use 1.'),
        dfptSymmetry:tr('保留默认空间对称性或选择 ISYM = 1 或 2。','Keep the default spatial symmetry or use ISYM = 1 or 2.'),
        integer:tr('请输入范围内的整数','Enter an integer in range'),number:tr('请输入有效数值并核对范围','Check the value and range'),
        invalidOption:tr('选项不适用于此任务','Unsupported setting for this task'),system:tr('标题限 80 字符，不可含注释符、分号或换行。','Use up to 80 characters without comment delimiters, semicolons or line breaks.'),
        cell:tr('请先为当前结构设置晶胞。','Set a cell for this structure first.'),units:tr('请先确认长度单位为 Å。','Verify the length unit is Å.'),
        periodic:tr('请先核对三维周期设置与真空层。','Check 3D periodicity and vacuum spacing.'),
        basis:tr('此原子的笛卡尔约束不能准确转换为晶格约束。请在原子表中核实。原子','Cartesian constraints cannot be expressed in direct coordinates for atom'),
        flags:tr('约束不完整，原子','Incomplete constraint at atom'),unknown:tr('请映射元素，原子','Map the element at atom'),
        mesh:tr('填写三个方向的网格。','Enter all three mesh dimensions.'),
        linePairs:tr('请为每段路径输入两个端点，每个端点一行。','Provide two lines per path segment, one per endpoint.'),
        line:tr('路径坐标或重复端点有误，行','Invalid path or repeated endpoint on line'),
        potcar:tr('POTCAR 数据段不完整，或 TITEL、VRHFIN 与 ENMAX 不匹配。','Incomplete POTCAR or inconsistent TITEL, VRHFIN and ENMAX.'),
        family:tr('检测到不同的势库，请核实 POTCAR。','Potential families differ. Verify POTCAR.'),
        order:tr('POTCAR 元素序列与 POSCAR 不符。','POTCAR and POSCAR element sequences differ.'),
        extra:tr('附加参数应每行一个 TAG = VALUE。','Use one TAG = VALUE per line.'),
        duplicate:tr('附加参数重复定义','Duplicate INCAR tag'),reserved:tr('此参数由模板控制或需要专用设置','Tag managed by a preset or requiring a dedicated setup'),
        plusU:tr('请按元素顺序完整填写 LDAUL、LDAUU 和 LDAUJ。','Set LDAUL, LDAUU and LDAUJ in species order.'),
        hybrid:tr('当前固定电荷路径模板不支持杂化泛函。','This fixed-density path does not support hybrids.'),
        tetra:tr('四面体法需要合适的网格。当前任务或点数不适用。','Tetrahedron integration needs a suitable mesh. Check task and k-point count.'),
        mag:tr('请输入初始磁矩','Enter initial moment'),phononFixed:tr('IBRION = 6 要求无冻结分量。保留约束请改用 IBRION = 5。','IBRION = 6 requires all directions free. Select IBRION = 5 to keep constraints.'),
        newBoundary:tr('生成文件使用三维周期，核对隔离方向的真空厚度。','3D periodicity enabled for export. Verify vacuum thickness.'),
        origin:tr('已平移到零原点。','Positions shifted to zero origin.'),handedness:tr('已反转第三个晶格矢量以保持右手系。','Reversed the third vector for a right-handed cell.'),
        grouped:tr('已按首现顺序合并元素，原子行号对照见 CHECKLIST。','Grouped by first element occurrence. See CHECKLIST for row mapping.'),
        mapped:tr('部分固定方向已换算到晶格基底。','Partial constraints mapped to lattice directions.'),
        velocity:tr('未写入速度，本项目不用于精确续算。','Velocities omitted. This is a fresh setup.'),
        attributes:tr('结构上的电荷和磁矩不会自动写入 INCAR。','Site charges and measured moments are not initial INCAR settings.'),
        unverified:tr('未核对 POTCAR，运行前请按清单补齐并验证。','POTCAR not checked. Supply and verify it before running.'),
        lowCutoff:tr('ENCUT 小于最大 ENMAX，建议提高并测试收敛。','ENCUT is below the highest ENMAX. Increase and test convergence.'),
        cellCutoff:tr('请考虑用 1.3 × 最大 ENMAX 起步，复核 Pulay 应力。','Consider 1.3 × maximum ENMAX initially. Check Pulay stress.'),
        shift:tr('偶数 Monkhorst–Pack 网格有偏移。核对晶格对称性。','Even Monkhorst–Pack meshes are shifted. Check lattice symmetry.'),
        dense:tr('k 点总数较大，请复核资源需求。','Large k mesh. Check resource requirements.'),
        charge:tr('需提供相同结构及参数的自洽 CHGCAR，核对 LMAXMIX 和倒易基底。','Supply a matching SCF CHGCAR. Check LMAXMIX and the reciprocal basis.'),
        md:tr('新起算。请核对系综、初速度、时间步长与温度。','Fresh start. Check ensemble, initial velocities, time step and temperature.'),
        phonon:tr('只计算当前晶胞的 Γ 点。请检查结构弛豫与位移收敛。','Γ of this cell only. Check relaxation and displacement convergence.'),
        cellMove:tr('固定分数方向仍随晶胞变化。','Fixed fractional axes move with the cell.'),
        dosOrder:tr('请填写递增且可分辨的手动区间：EMIN < EMAX。','Enter a resolvable, increasing manual window: EMIN < EMAX.'),
        dosReversed:tr('附加项 EMIN > EMAX 已原样保留，可能由 VASP 自动确定范围。请按版本核对 DOSCAR，勿当作手动区间。',
            'Extra tags EMIN > EMAX preserved. VASP may choose the range automatically. Verify DOSCAR for this version rather than treating it as a manual window.'),
        dosCoarse:tr('估算能量步长大于 SIGMA。建议增加 NEDOS 并比较峰形；这只是采样提示，不是收敛判据。',
            'Nominal energy spacing exceeds SIGMA. Increase NEDOS and compare peaks. This is a sampling hint, not a convergence test.'),
        tetraShift:tr('ISMEAR = −5：当前偶数方向使 Monkhorst–Pack 网格偏移。建议选 Gamma 中心网格，核对晶格对称性。',
            'ISMEAR = −5: even divisions shift the Monkhorst–Pack mesh. Prefer a Gamma-centered grid and check symmetry.'),
        tetraForce:tr('四面体法的力可能不适合金属弛豫。','Tetrahedron forces can be unsuitable for metal relaxation.'),
        version:tr('目标版本不支持此设置。请修改参数或核实目标版本。','Not supported by this target. Change the setting or verify the target version.'),
        dependency:tr('依赖不满足或参数组合不兼容。','Missing dependency or incompatible settings.'),
        fileTag:tr('这是独立文件名，不能写作 INCAR 参数。','This is a separate file, not an INCAR tag.'),
        boolean:tr('请使用逻辑值 .TRUE. 或 .FALSE.。','Use a logical value: .TRUE. or .FALSE.'),
        unverifiedHdf5:tr('未核实 HDF5 编译支持。请向管理员确认后再运行。','HDF5 support is unverified. Check your build before running.'),
        unverifiedWannier90:tr('未核实 Wannier90 接口。请检查实际编译配置。','Wannier90 interface not verified. Check the actual build.'),
        uncheckedTags:tr('请核对以下额外依赖或未完全校验的标签。','Verify the following additional dependencies or partially checked tags.'),
        extras:tr('仅检查附加标签的格式、冲突及部分依赖。请按版本核对物理含义。','Only syntax, conflicts and selected dependencies were checked. Review added tags for your version.')
    };
    const tip=s=>el('p','rs-sub',s);
    const block=(...items)=>{const card=el('div','sc-box');card.append(...items);return card;};
    const initial=vaspDefaults(),groups=speciesPlan(frame);
    if(precision>=6 && precision<=14)initial.precision=precision;
    const baseName=source.replace(/\.[^.]+$/,'').replace(/[^\w.-]/g,'_').slice(0,52);
    initial.system=baseName||'Structure';
    const job=select('vg-job',vaspJobs.map((v,k)=>[v,jobs[k]]));
    const nav=el('nav','sc-tabs'),form=el('section','rs-card sc-box sc-form'),preview=el('section','rs-card sc-box sc-code');
    const parts=[],nodes={},labels={};
    const tab=(key,label,...children)=>{
        const c=btn(label,'vg-'+key,()=>switchTab(key),'plain');
        const section=block(...children);
        nav.append(c);form.append(section);parts.push({key,c,section});
        return section;
    };
    function switchTab(key){
        for(const r of parts){r.section.hidden=r.key!==key;r.c.setAttribute('aria-pressed',String(r.key===key));}
        form.scrollTop=0;
    }
    const ctrl=(key,label,node,help)=>{
        const f=field(label,node,help);
        nodes[key]=node;labels[key]=f;
        return f;
    };
    const num=(key,label,attrs={},help)=>ctrl(key,label,input('number','vg-'+key,{step:'any',value:initial[key],...attrs}),help);
    const check=(key,label)=>ctrl(key,label,input('checkbox','vg-'+key,{checked:!!initial[key]}));
    const list=(key,label,items)=>ctrl(key,label,select('vg-'+key,items.map(v=>Array.isArray(v)?v:[v,String(v)]),initial[key]));
    const mesh=[0,1,2].map(i=>input('number','vg-k'+i,{step:1,min:1,max:999,value:1}));
    const mag=groups.map(g=>input('text','vg-mag',{placeholder:g.count>1?'μB  /  +1 -1 …':'μB'}));
    const meshRow=row(...mesh.map((m,i)=>field('k'+(i+1),m)));
    const magRows=block(...groups.map((g,i)=>field(g.element+' × '+g.count+' (μB)',mag[i])));
    const path=ref(el('textarea','sc-paste'),'vg-path');
    const add=ref(el('textarea','sc-paste'),'vg-extra');
    path.placeholder='0 0 0 ! G\n0.5 0 0 ! X\n\n0.5 0 0 ! X\n0.5 0.5 0 ! M';
    add.placeholder='ALGO = Normal\nLASPH = .TRUE.';
    const needsPbc=frame.pbc?.length!==3 || !frame.pbc.every(Boolean) || frame.pbcKnown?.some(v=>!v);
    const system=ctrl('system','SYSTEM',input('text','vg-system',{value:initial.system,maxLength:80}));
    const species=el('div','sc-species');
    for(const g of groups)species.append(el('span','',g.element+' × '+g.count));
    const note=ref(tip(''),'vg-guide');
    const target=list('version',tr('目标版本','Target VASP'),vaspVersions);
    const preset=row(field(tr('计算任务','Calculation'),job),target,btn(tr('重置参数','Reset settings'),'vg-reset',()=>presetFor(job.value,true),'plain'));
    const checksBefore=mountOperationPreflight({doc,frame:()=>frame,options:()=>({target:'vasp-input',threeD:nodes.threeD.checked})});
    signal.addEventListener('abort',checksBefore.dispose,{once:true});
    nav.setAttribute('aria-label',tr('VASP 输入设置与教学','VASP settings and lessons'));
    form.append(checksBefore.panel,preset,tip(tr('网格、电子收敛和输出开关按任务保留。切换任务共用目标版本、编译选项、ENCUT、自旋和附加项。','Mesh, electronic tolerance and output switches are per task. The target build, ENCUT, spin and extra tags are shared.')),nav);
    const gridNote=ref(tip(''),'vg-grid-note');
    const dosOptions=block(
        row(list('dosWindow',tr('DOS 能窗','DOS window'),[['auto',tr('自动','Auto')],['manual',tr('手动','Manual')]]),
            num('nedos','NEDOS',{step:1,min:2,max:100000})),
        row(num('emin','EMIN (eV)'),num('emax','EMAX (eV)')),gridNote,
        tip(tr('上下限用计算中的绝对能量，不是 E − E_F。自动模式不另写上下限，已有附加项仍生效。NEDOS 不改变 k 网格。',
            'Use absolute energies on the run’s scale, not E − E_F. Auto adds no bounds; Extra tags still apply. NEDOS does not refine the k mesh.')));
    const phononEstimate=ref(tip(''),'vg-phononEstimate');
    phononEstimate.setAttribute('aria-live','polite');
    const vibration=block(list('phononMethod',tr('IBRION · Γ 点有限差分','IBRION · Γ finite differences'),[
        ['auto',tr('沿用模板 · 6','Preset · 6')],
        ['5',tr('5 · 逐一位移，支持笛卡尔冻结','5 · All free directions, supports Cartesian constraints')],
        ['6',tr('6 · 按空间对称性约简','6 · Reduce by spatial symmetry')]]),
        row(list('phononNfree',tr('NFREE · 每方向位移','NFREE · Displacements per direction'),[
            ['auto',tr('沿用模板 · 2','Preset · 2')],
            ['2',tr('2 · 中心差分','2 · Central')],
            ['4',tr('4 · 四个位移','4 · Four displacements')],
            ['1',tr('1 · 单边，不推荐','1 · One-sided, discouraged')]]),
            num('displacement','POTIM (Å)',{min:0})),
        phononEstimate,tip(tr('只有 IBRION = 5 读取冻结分量，此时 Direct 坐标后的 T/F 指笛卡尔方向。这里不是声子色散；需自行核对超胞和收敛。',
            'Only IBRION = 5 honors constraints: T/F after Direct positions means Cartesian components. This is not a phonon dispersion; verify supercell size and convergence.')));
    tab('calculation',tr('任务','Task'),note,system,species,
        check('threeD',tr('已核对真空，按三维周期生成','Vacuum checked. Use 3D periodicity.')),
        row(num('encut','ENCUT (eV)'),list('prec','PREC',['Accurate','Normal','High'])),
        row(num('ediff','EDIFF (eV)'),num('nelm','NELM',{min:1,step:1})),
        row(list('smear','ISMEAR',[[0,'0 · Gaussian'],[-1,'−1 · Fermi'],[1,'1 · MP'],[2,'2 · MP'],[-5,'−5 · Tetra.']]),num('sigma','SIGMA (eV)')),
        list('isif',tr('ISIF · 晶胞自由度','ISIF · cell degrees of freedom'),[
            ['auto',tr('模板 · 3','Preset · 3')],['3',tr('3 · 原子、形状、体积','3 · Ions, shape, volume')],
            ['4',tr('4 · 原子和形状，定体积','4 · Ions and shape, fixed volume')],['8',tr('8 · 原子和体积，定形状','8 · Ions and volume, fixed shape')]]),
        row(num('nsw','NSW',{step:1,min:1}),num('force','|EDIFFG| (eV/Å)'),num('pressure',tr('外压 (GPa)','Pressure (GPa)'))),
        row(num('temperature','T (K)'),num('dt','POTIM (fs)'),list('lmax','LMAXMIX',[2,4,6])),dosOptions,vibration,
        tip(tr('ENCUT 与 k 网格需要分别测试收敛。EDIFF 为电子收敛阈值，|EDIFFG| 按力判据写为负数。','Converge ENCUT and the k mesh independently. EDIFF sets electronic tolerance. |EDIFFG| is written negative for a force criterion.')));
    const meshOptions=block(row(list('style',tr('网格类型','Grid'),['Gamma','Monkhorst-Pack']),
        list('meshMode',tr('生成方式','Sampling'),[['spacing',tr('按间距','Spacing')],['manual',tr('手动网格','Manual')]])),
        num('spacing','Δk (Å⁻¹)'),meshRow,
        tip(tr('对包含 2π 的倒易矢量使用 ceil(|bᵢ| / Δk)。大真空层可手动设对应方向为 1，需按体系核对。','Uses ceil(|bᵢ| / Δk), including 2π. Consider a manual 1 along a vacuum axis after checking the system.')));
    const pathOptions=block(num('perLine',tr('每段点数','Points per segment'),{step:1,min:2}),path,
        tip(tr('相对当前 POSCAR 的倒易基矢。每段独立输入起点和终点，坐标后可用 ! 标注。示例仅说明格式，需自行核实高对称点。','Use the reciprocal basis of this POSCAR. Enter two endpoints per segment and optional labels after !. The placeholder illustrates syntax only. Verify symmetry points.')));
    tab('mesh',tr('k 点','k points'),meshOptions,pathOptions);
    const waveWriteControls=row(check('writeCharge','LCHARG'),check('writeWave','LWAVE'));
    const waveWriteNote=tip(tr('分波电荷流程只读取收敛的 WAVECAR 副本，不请求重写 CHGCAR 或 WAVECAR。','Band-decomposed charge uses a copy of a converged WAVECAR without requesting a new CHGCAR or WAVECAR.'));
    tab('magnetic',tr('自旋与输出','Spin and output'),list('spin','ISPIN',[[1,tr('1 · 非自旋极化','1 · Unpolarized')],[2,tr('2 · 共线自旋','2 · Collinear')]]),
        magRows,tip(tr('每个元素填一个共用初值，或按该元素在原结构中的出现顺序逐个输入，例如 2 -2。导出时自动对齐 POSCAR 行。','Enter one moment per species or one per site in that species’ original order, e.g. 2 -2. Values follow the exported POSCAR rows.')),
        check('projection',tr('轨道投影 · LORBIT = 11','Orbital projections · LORBIT = 11')),
        waveWriteControls,waveWriteNote,num('precision',tr('POSCAR 小数位','POSCAR decimals'),{min:6,max:14,step:1}));
    // Keep these choices local to the current task. A second SCF/optical
    // calculation must not leak its requested files into a separate MD preset.
    const seedOptions=[
        ['auto',tr('沿用模板 · 不指定','Preset · omit')],
        ['fresh',tr('从头计算 · 0 / 2','Fresh start · 0 / 2')],
        ['charge',tr('电荷密度 · 0 / 1','CHGCAR · 0 / 1')],
        ['wave',tr('波函数 · 1 / 0','WAVECAR · 1 / 0')],
        ['both',tr('波函数与密度 · 1 / 1','WAVECAR + CHGCAR · 1 / 1')],
        ['basis',tr('续变胞 · 定基组 2 / 0','Resume cell · fixed basis 2 / 0')]
    ];
    const seed=block(list('restart',tr('电子初态 · ISTART / ICHARG','Electronic seed · ISTART / ICHARG'),seedOptions),
        tip(tr('仅电子初态。文件须自备，见「文件与分析」。这里不恢复离子速度，也不读取重启文件。',
            'Electrons only. See Files and analysis for required files. No restart file is read or ionic velocities restored.')));
    const dipoleOptions=block(row(...['X','Y','Z'].map((axis,i)=>
        num('dipole'+axis,'DIPOL · '+['a','b','c'][i],{min:0,max:1}))),
        tip(tr('填导出 POSCAR 基底中的分数坐标 [0,1)，以薄层质心为参考，不是 Å。检查真空厚度；法向须垂直于另两轴。',
            'Use fractional coordinates [0,1) near the slab center of mass in the exported POSCAR basis, not Å. Verify vacuum and a normal perpendicular to both other axes.')));
    const slab=block(list('dipoleAxis',tr('中性薄层 · 偶极修正方向','Neutral slab · dipole correction'),[
        ['off',tr('不指定','Omit')],['1','a · IDIPOL = 1'],['2','b · IDIPOL = 2'],['3','c · IDIPOL = 3']]),dipoleOptions);
    const uFields=groups.map(({element},i)=>{
        initial['uL'+i]=-1;initial['uValue'+i]='';
        return row(list('uL'+i,element+' · LDAUL',[[-1,tr('不加 U','Off')],[0,'s'],[1,'p'],[2,'d'],[3,'f']]),
            num('uValue'+i,element+' · Ueff (eV)',{min:0}));
    });
    const uBandNote=tip(tr('能带的 LMAXMIX 请在「任务」中指定，并核对源 CHGCAR。','Set LMAXMIX in Task for bands and check the source CHGCAR.'));
    const uRows=block(tip(tr('按 POSCAR 元素顺序填正的 Ueff = U − J，本模板用 LDAUJ = 0。数值须与势和泛函匹配。',
        'Enter positive Ueff = U − J in POSCAR order. This preset sets LDAUJ = 0. Match values to the potentials and functional.')),
        ...uFields,list('uMix','LMAXMIX',[['auto',tr('按轨道 · d → 4，f → 6','By orbital · d → 4, f → 6')],2,4,6]),uBandNote);
    const symmetry=block(list('symmetry',tr('ISYM · 空间对称性','ISYM · Spatial symmetry'),[
        ['auto',tr('由 VASP 或附加项决定','VASP default or Extra tags')],
        ['-1',tr('−1 · 完全关闭','−1 · Off completely')],['0',tr('0 · 仅保留 k↔−k','0 · Keep k↔−k only')],
        ['1',tr('1 · 电荷密度对称化','1 · Symmetrize charge density')],
        ['2',tr('2 · 节省内存的对称化','2 · Memory-saving symmetrization')],
        ['3',tr('3 · 根据轨道构造对称密度','3 · Construct symmetric density from orbitals')]]),
        num('symprec',tr('SYMPREC · 对称性容差','SYMPREC · Symmetry tolerance'),{min:0,placeholder:tr('留空 · 通常 1E−5','Blank · typically 1E−5')}),
        tip(tr('缺陷、表面、微小畸变或磁序可能降低对称性。较小容差更严格；先检查几何、MAGMOM 和 OUTCAR，不要用大容差掩盖畸变。',
            'Defects, surfaces, small distortions and magnetic order can lower symmetry. Smaller tolerances are stricter. Check geometry, MAGMOM and OUTCAR; do not hide a distortion with loose tolerance.')));
    tab('model',tr('电子模型','Electronic model'),symmetry,seed,slab,
        check('plusU',tr('Dudarev DFT+U · 按元素','Dudarev DFT+U · by species')),uRows);
    const optRows=block(row(num('optBands','NBANDS',{min:1,step:1,placeholder:tr('必填 · 含空带','Required · include empty bands')}),
        num('optShift','CSHIFT (eV)',{min:0}),num('optNedos','NEDOS',{min:2,max:100000,step:1})),
        tip(tr('先查同体系默认能带数，再试 2–3 倍。DOS 任务沿用「任务」中的 NEDOS。还需收敛 k 网格和展宽。',
            'Find the default band count for your system, then try 2–3×. DOS shares NEDOS from Task. Converge the k mesh and broadening separately.')));
    const partialOptions=block(
        ctrl('parchgBands',tr('IBAND · 源计算能带编号','IBAND · Bands in the source run'),
            input('text','vg-parchgBands',{value:initial.parchgBands,maxLength:2048,placeholder:'4 5'})),
        check('splitBands',tr('按带分文件 · LSEPB','Write one file per band · LSEPB')),
        tip(tr('从源 EIGENVAL / OUTCAR 找到目标带（从 1 开始，例如 4 5，不是通用值）。使用所有 k 点；默认合写 PARCHG，分带时写 PARCHG.<带号>.ALLK。共线自旋输出是总密度和磁化密度。',
            'Find the one-based indices in the source EIGENVAL or OUTCAR (e.g. 4 5, not universal). All k points contribute. The default is one PARCHG; split mode writes PARCHG.<band>.ALLK. Collinear spin gives total and magnetization densities.')),
        tip(tr('先在独立目录准备源 WAVECAR 的副本。保持 POSCAR、势、k 网格、带数、ENCUT、ISYM、自旋和可执行程序类型相同。表单中的确认不代表程序已读文件。',
            'Use a copy of WAVECAR in a separate run directory. Match POSCAR, potentials, k mesh, band count, ENCUT, ISYM, spin and executable flavor. Confirmation here does not verify any file.')),
        check('waveMatched',tr('我已核对源 WAVECAR 已收敛且与本输入一致','I checked that the source WAVECAR is converged and matches these inputs')));
    const dfptOptions=block(
        tip(tr('LEPSILON + LRPA = .FALSE. 计算离子钳制的静态电子介电张量及 Born 有效电荷。它不产生频率光谱，也不包含离子松弛贡献。只支持中性非磁性体相、常规 PAW LDA/PBE/PBEsol。',
            'LEPSILON with LRPA = .FALSE. gives the ion-clamped static electronic dielectric tensor and Born effective charges, not a frequency spectrum or ionic-relaxation response. This preset uses neutral nonmagnetic bulk and conventional PAW LDA/PBE/PBEsol.')),
        tip(tr('MgO 初始试算：Gamma 6 × 6 × 6、EDIFF = 1E−8 eV、ISMEAR = 0、SIGMA = 0.05 eV。不要照搬结果；先核对带隙和占据，再收敛截断能、k 网格和电子残差。不需为了此任务增加空带。',
            'MgO trial: Gamma 6 × 6 × 6, EDIFF = 1E−8 eV, ISMEAR = 0, SIGMA = 0.05 eV. Verify gap and occupations, then converge cutoff, k mesh and electronic residuals. No extra empty bands are needed for this workflow.')),
        check('bulkGap',tr('我已确认是中性非磁性三维体相，并在所用泛函下核实带隙','I verified a neutral nonmagnetic 3D bulk crystal and a gap with this functional')));
    const responseControls=block(
        check('partialCharge',tr('能带分波电荷 · PARCHG','Band-decomposed charge · PARCHG')),partialOptions,
        check('dfpt',tr('DFPT 静态介电与 Born 有效电荷','DFPT static dielectric and Born charges')),dfptOptions);
    const properties=block(
        list('locpot',tr('局域势 · LOCPOT','Local potential · LOCPOT'),[
            ['off',tr('不指定','Omit')],['electrostatic',tr('静电势 · LVHAR','Electrostatic · LVHAR')],['total',tr('含交换关联 · LVTOT','Include XC · LVTOT')]]),
        check('aecharge',tr('全电子密度 · LAECHG','All-electron density · LAECHG')),
        tip(tr('Bader 准备要求「自旋与输出」中开启传统 CHGCAR；分析程序另备。',
            'Bader preparation needs legacy CHGCAR in Spin and output. Supply your own analysis tool.')),
        check('elf',tr('电子局域函数 · ELFCAR','Electron localization · ELFCAR')),
        tip(tr('采用 KPAR = 1。5.4.4 未自设并行参数时另用 NPAR = 1；勿同时设 NCORE 和 NPAR。',
            'Uses KPAR = 1. On 5.4.4, band parallelism defaults here to NPAR = 1. Do not combine NPAR and NCORE.')),
        check('optics',tr('独立粒子光谱 · LOPTICS','Independent-particle optics · LOPTICS')),optRows,responseControls);
    const propertyNote=tip(tr('请选择静态自洽或 DOS。使用固定结构及常规 k 网格，不在能带路径或离子步上生成这些性质。',
        'Select Static SCF or DOS. These presets require fixed geometry and a regular mesh, not a band path or ionic steps.'));
    tab('properties',tr('电荷与光谱','Charge and optics'),propertyNote,properties);
    const summary=ref(el('div','ig-output-summary'),'vg-summary');
    const summaryHint=ref(tip(''),'vg-summary-hint');
    tab('outputs',tr('文件与分析','Files and analysis'),summaryHint,summary);
    function describeOutputs(){
        const {exported,needs,outputs,grid}=vaspOutputGuide(project,tr);
        setNote(gridNote,grid);
        const group=(title,...items)=>{
            const section=el('section','ig-output-group');
            section.append(el('h3','ig-output-title',title),...items);
            return section;
        };
        const detail=value=>el('p','ig-output-note',value);
        const cards=el('div','ig-output-grid');
        for(const [name,use] of outputs)cards.append(group(name,detail(use)));
        summary.replaceChildren(
            group(tr('ZIP 内的文件','Files in the ZIP'),el('code','ig-output-code',exported.join(' · '))),
            group(tr('运行前自备 · 不在 ZIP 内','Supply before running · not in ZIP'),...needs.map(detail)),
            group(tr('运行后预计输出 · 不在 ZIP 内','Expected after running · not in ZIP'),
                detail(tr('仅按输入推断，未运行或核验结果。请核对实际版本、编译选项和收敛状态。',
                    'Inferred only. No run or result verification. Check the version, build and convergence.')),
                ...(grid?[detail(grid)]:[]),cards));
        setNote(summaryHint,'');
    }
    const potStatus=ref(tip(''),'vg-pot-status'),potList=el('div','sc-list');
    const choose=input('file','vg-local');choose.hidden=true;
    const potName=input('text','vg-pot-name',{value:'POTCAR',maxLength:220});
    potName.setAttribute('aria-label',tr('同目录势文件名','Potential file in this folder'));
    const canReadFolder=allowPotentialRead && typeof api?.folder==='string' && typeof api.join==='function' && typeof api.rpc==='function';
    const fetch=btn(tr('核对同目录文件','Read in folder'),'vg-read',()=>checkFile(),'plain');
    const pick=btn(tr('选择本机文件','Choose local file'),'vg-pick',()=>choose.click());
    const checkedFrom=ref(tip(''),'vg-checked-source');
    const recommend=btn(tr('采用起始 ENCUT','Use initial ENCUT'),'vg-suggest',()=>{
        if(suggestion){nodes.encut.value=suggestion;render();}
    });
    const forget=btn(tr('移除核对结果','Clear check'),'vg-drop',()=>{potentials=undefined;potError='';choose.value='';render();},'plain');
    tab('potential','POTCAR',tip(tr('仅核对自己持有的 POTCAR。文件内容不进入项目。未核对时仅按元素顺序给出占位清单。','Check your own POTCAR. Its content stays out of the project. Without a check, the list gives element order only.')),
        ...(allowPotentialRead ? [...(canReadFolder?[row(potName,fetch)]:[]),row(choose,pick),checkedFrom,potStatus,potList,row(recommend,forget)] :
            [tip(tr('当前为未保存结构。此处仅生成 POTCAR.spec；保存 ZIP 后从授权势库配齐文件。','This structure is unsaved. Only POTCAR.spec is generated here. Add licensed potentials after exporting.'))]));
    const capabilities=[['unknown',tr('未核实','Not verified')],['yes',tr('已编译','Included')],['no',tr('未编译','Not included')]];
    const buildHelp=tip(tr('按实际可执行文件填写。此处只用于校验，不会安装组件、启用标签或连接服务器。','Use the actual build configuration. These checks do not install components, enable tags or contact the server.'));
    path.setAttribute('aria-label',tr('能带路径端点','Band path endpoints'));
    add.setAttribute('aria-label',tr('附加 INCAR 标签','Extra INCAR tags'));
    tab('advanced',tr('附加项','Extra tags'),
        list('algo','ALGO',[['auto',tr('不指定','Omit')],'Normal','Fast','VeryFast','All','Damped']),
        list('ivdw',tr('IVDW · 色散修正','IVDW · dispersion'),[
            ['auto',tr('不指定','Omit')],['0',tr('0 · 无','0 · None')],['10','10 · DFT-D2'],['11','11 · D3(0)'],
            ['12','12 · D3(BJ)'],['3','3 · DFT-ulg'],['4','4 · dDsC'],['20','20 · TS'],['21','21 · TS/HI'],
            ['202','202 · MBD@rsSCS'],['263','263 · MBD@rSC/FI'],['13','13 · DFT-D4'],
            ['14','14 · libMBD'],['15','15 · simple-DFT-D3']]),
        row(check('lasph','LASPH'),check('addgrid','ADDGRID')),
        tip(tr('勾选才写入 .TRUE.。手动设置同一标签前，请取消勾选。','Checked boxes write .TRUE. Uncheck before specifying the same tag below.')),
        row(list('hdf5','HDF5',capabilities),list('wannier90','Wannier90',capabilities),
            list('r2scanPatch',tr('R2SCAN · 补丁 4','R2SCAN · patch 4'),[
                capabilities[0],['yes',tr('已应用','Applied')],['no',tr('未应用','Not applied')]])),buildHelp,
        tip(tr('每行一个 INCAR 标签。已有项目请在对应页修改，避免二次覆盖。','One INCAR tag per line. Change existing tags in their own controls to avoid overrides.')),add);

    // Help is transient; blocking conditions remain visible next to the preview.
    const hints={
        symmetry:tr('5.4.4 可用，不需插件。默认不写。0 保留 k↔−k 约简，−1 完全关闭；混合泛函优先保留程序默认。',
            '5.4.4, no plugin. The preset omits ISYM by default. 0 keeps k↔−k reduction, −1 disables it. Prefer the engine default for hybrid calculations.'),
        symprec:tr('5.4.4 可用，不需插件。VASP 默认 1E−5；越大越宽松。关闭空间对称性时留空。',
            '5.4.4, no plugin. VASP defaults to 1E−5. Larger is more permissive. Omit when spatial symmetry is off.'),
        phononMethod:tr('5.4.4 与所列 6.x 可用，不需插件。6 优先用于无约束且可利用对称性的体系。',
            '5.4.4 and listed 6.x, no plugin. Prefer 6 for unconstrained systems where symmetry applies.'),
        phononNfree:tr('5.4.4 可用。2 用 ±POTIM，4 加 ±2POTIM；1 不推荐。','5.4.4. 2 uses ±POTIM; 4 adds ±2POTIM. 1 is discouraged.'),
        displacement:tr('5.4.4 可用。单位 Å，不是 MD 时间步。VASP 可能将过大的数改回 0.015 Å。',
            '5.4.4. Å, not the MD time step. VASP may replace an excessive value with 0.015 Å.'),
        plusU:tr('5.4.4 可用 LDAUTYPE = 2。核对 PAW 通道，不预设元素的 U。','5.4.4: LDAUTYPE = 2. Check PAW channels. U is not inferred from species.'),
        uMix:tr('5.4.4 可用。核对源和目标；读固定密度时不补回高角动量分量。','5.4.4: check source and target. Fixed-density runs cannot restore missing high-l terms.'),
        dipoleAxis:tr('5.4.4 可用。仅中性薄层；设 LDIPOL、IDIPOL 和 DIPOL。','5.4.4: neutral slabs only. Sets LDIPOL, IDIPOL and DIPOL.'),
        restart:tr('5.4.4 可用。核对旧计算实际输出的 WAVECAR 和 CHGCAR；写出开关不会提供输入。','5.4.4: verify previous WAVECAR and CHGCAR. Output switches cannot supply inputs.'),
        locpot:tr('5.4.4 可用。静电势含离子与 Hartree 项；总局域势还含交换关联。','5.4.4: electrostatic means ionic + Hartree. Total local potential also includes XC.'),
        aecharge:tr('5.4.4 可用。PAW 细网格重构；Bader 分析是独立的外部步骤。','5.4.4: PAW reconstruction on the fine grid. Bader analysis is an external step.'),
        elf:tr('5.4.4 可用。仅共线；请核对 KPAR、实际程序和 FFT 网格。','5.4.4: collinear only. Check KPAR, the target build and the FFT grid.'),
        optics:tr('5.4.4 可用；与四面体积分组合要求 ≥ 6.3。不是包含激子的光谱。','5.4.4; tetrahedron integration requires ≥ 6.3. No excitonic effects.'),
        optBands:tr('5.4.4 可用。不猜测势的价电子数。与旧 WAVECAR 不匹配可能导致重新起算。',
            '5.4.4: valence counts are not guessed. Incompatible WAVECAR band counts may trigger a fresh start.'),
        optShift:tr('5.4.4 可用。洛伦兹展宽；同时核对 ISMEAR 和 SIGMA。','5.4.4: Lorentzian shift. Also check ISMEAR and SIGMA.'),
        optNedos:tr('5.4.4 可用。光学频率网格点数，不能替代空带。','5.4.4: optical frequency-grid size, not a substitute for empty bands.'),
        partialCharge:tr('5.4.4 和所列 6.x；传统 PARCHG，无插件。用同条件自洽 WAVECAR；不支持非共线、SOC 或 HDF5 路线。',
            '5.4.4 and listed 6.x; legacy PARCHG, no plugin. Needs a matching SCF WAVECAR. No noncollinear, SOC, or HDF5 route.'),
        parchgBands:tr('5.4.4 可用。编号从 1 开始；按源计算读带和实际 NBANDS，不从元素猜测。','5.4.4. One-based; use the source band list and actual NBANDS, not a guess from elements.'),
        splitBands:tr('5.4.4 可用。仅分带，不分 k 点。','5.4.4. Splits by band, never by k point.'),
        dfpt:tr('5.4.4 和所列 6.x，无插件。静态常规 PAW；不与 LOPTICS、有限电场或离子位移联用。',
            '5.4.4 and listed 6.x, no plugin. Static conventional PAW; not combined with LOPTICS, finite electric fields or ionic displacements.'),
        version:tr('默认 5.4.4。版本不代表编译选项；附加项中可登记 HDF5 和 Wannier90。','Default: 5.4.4. A version does not prove build support. Record HDF5 and Wannier90 under Extra tags.'),
        isif:tr('3 和 4 适用于 5.4.4；8 要求 ≥ 6.4.1。定体积不弛豫体积。','3 and 4 work in 5.4.4; 8 requires ≥ 6.4.1. Fixed volume cannot relax hydrostatic pressure.'),
        algo:tr('Fast 与 VeryFast 的实现从 6.0 起有变。杂化泛函不支持 VeryFast。','Fast and VeryFast changed in 6.0. VeryFast is not supported for hybrid functionals.'),
        ivdw:tr('5.4.4 可用 D3 和 MBD@rsSCS。263 需 ≥ 6.1。外部库：13 需 DFT-D4 和 ≥ 6.2，14 需 libMBD 和 ≥ 6.4.3，15 需 simple-DFT-D3 和 ≥ 6.6。','5.4.4 supports D3 and MBD@rsSCS. 263 needs ≥ 6.1. External libraries: 13 needs DFT-D4 and ≥ 6.2, 14 libMBD and ≥ 6.4.3, 15 simple-DFT-D3 and ≥ 6.6.'),
        r2scanPatch:tr('METAGGA = R2SCAN 需要 VASP 5.4.4 补丁 4 或 ≥ 6.2.0。','METAGGA = R2SCAN requires VASP 5.4.4 patch 4 or ≥ 6.2.0.'),
        hdf5:tr('LH5 要求 ≥ 6.0 和 HDF5 支持。自 6.2 起可查 -DVASP_HDF5。','LH5 requires ≥ 6.0 and HDF5 support. Check -DVASP_HDF5 from 6.2 onward.'),
        wannier90:tr('LWANNIER90 要求目标程序编译了 Wannier90 接口，不能仅凭版本判断。','LWANNIER90 needs the compiled Wannier90 interface, not just a matching version.'),
        lasph:tr('5.4.4 可用。PAW 球内非球形梯度修正，适用于部分过渡金属氧化物。','Available in 5.4.4. Aspherical PAW corrections matter for transition metal oxides.'),
        addgrid:tr('5.4.4 可用。辅助网格可能降低力的噪声，需针对体系核实。','Available in 5.4.4. An extra support grid may reduce force noise; verify on your system.'),
        encut:tr('5.4.4 可用。请以本地势文件中最大的 ENMAX 为参照。','Available in 5.4.4. Compare with the highest ENMAX of your local potentials.'),
        dosWindow:tr('手动模式需同时填写 EMIN 和 EMAX，不能与附加项重复。','Manual requires both EMIN and EMAX. Do not duplicate them in Extra tags.'),
        nedos:tr('含两端点估算 ΔE = (EMAX − EMIN)/(NEDOS − 1)。以 DOSCAR 实际能量列为准。','Nominal spacing including endpoints: ΔE = (EMAX − EMIN)/(NEDOS − 1). Verify the actual energies in DOSCAR.'),
        style:tr('5.4.4 使用独立 KPOINTS；KPOINTS_OPT 要求 ≥ 6.3，不是 INCAR 标签。','5.4.4 uses a separate KPOINTS file. KPOINTS_OPT requires ≥ 6.3 and is not an INCAR tag.')
    };
    for(const [key,help] of Object.entries(hints)){
        const heading=labels[key].querySelector('span');
        bindCompatibilityTip(heading,()=>('VASP '+nodes.version.value+' · '+help),{signal});
    }
    const guideStatus=ref(tip(''),'vg-lesson-note');
    guideStatus.setAttribute('role','status');
    const lessonRoot=tab('lessons',tr('参数与案例','Parameter lessons'),guideStatus);
    const guide=mountInputGuide({doc,root:lessonRoot,engine:'vasp',tr,signal,
        lessons:[...inputLessons('vasp'),...vaspExtraLessons],onLocate:locate});
    setNote(guideStatus,'');
    for(const event of ['input','change'])guide.panel.addEventListener(event,()=>setNote(guideStatus,''),{signal});
    function locate(id){
        setNote(guideStatus,'');
        let key='calculation',node;
        const fields={ENCUT:'encut',EDIFF:'ediff',ISMEAR:'smear',ISIF:'isif',EDIFFG:'force',
            PSTRESS:'pressure',NEDOS:'nedos',IBRION:'phononMethod',NFREE:'phononNfree',POTIM:job.value==='phonon'?'displacement':'dt'};
        if(id==='ISYM'||id==='SYMPREC'){
            key='model';node=nodes[id==='ISYM'?'symmetry':'symprec'];
        }else if(['LDAU','LDIPOL','ISTART'].includes(id)){
            key='model';node=nodes[{LDAU:'plusU',LDIPOL:'dipoleAxis',ISTART:'restart'}[id]];
        }else if(['LVHAR','LAECHG','LELF','LOPTICS','LPARD','LEPSILON'].includes(id)){
            key='properties';node=nodes[{LVHAR:'locpot',LAECHG:'aecharge',LELF:'elf',LOPTICS:'optics',LPARD:'partialCharge',LEPSILON:'dfpt'}[id]];
        }else if(id==='KPOINTS'){key='mesh';node=job.value==='bands'?path:nodes.style;}
        else if(id==='EMIN'||id==='EMAX')node=nodes[nodes.dosWindow.value==='manual'?id.toLowerCase():'dosWindow'];
        else if(['LORBIT','LCHARG','LWAVE'].includes(id)){
            key='magnetic';node=nodes[{LORBIT:'projection',LCHARG:'writeCharge',LWAVE:'writeWave'}[id]];
        }
        else if(id==='POTCAR'){key='potential';node=pick;}
        else if(id==='MAGMOM'){key='magnetic';node=nodes.spin.value==='2'?mag[0]:nodes.spin;}
        else if(id==='ICHARG' && job.value==='bands'){key='mesh';node=path;}
        else if(id==='METAGGA'){key='advanced';node=nodes.version.value==='5.4.4'?nodes.r2scanPatch:add;}
        else if(['ALGO','ADDGRID','LASPH','LWANNIER90','LH5','IVDW'].includes(id)){
            key='advanced';node=nodes[{LWANNIER90:'wannier90',LH5:'hdf5'}[id]||id.toLowerCase()];
        }else node=nodes[fields[id]];
        if(!node || node.disabled || node.closest('.rs-field')?.hidden){
            const task={LVHAR:jobs[0]+' / DOS',LAECHG:jobs[0]+' / DOS',LELF:jobs[0]+' / DOS',LOPTICS:jobs[0]+' / DOS',LPARD:jobs[0],LEPSILON:jobs[0],
                ISTART:[jobs[0],jobs[1],jobs[2],jobs[5]].join(' / '),LDIPOL:[jobs[0],jobs[1],jobs[5]].join(' / '),ISIF:jobs[2],EDIFFG:jobs[1]+' / '+jobs[2],PSTRESS:jobs[2],NEDOS:jobs[5],EMIN:jobs[5],EMAX:jobs[5],
                ISYM:[jobs[0],jobs[1],jobs[2]].join(' / '),SYMPREC:[jobs[0],jobs[1],jobs[2]].join(' / '),
                IBRION:jobs[7],NFREE:jobs[7],POTIM:jobs[3]+' / '+jobs[4]+' / '+jobs[7],ICHARG:jobs[6]}[id];
            setNote(guideStatus,task?tr('此项对应任务：','Use this task: ')+task:
                tr('当前模板未开放此设置。教学内容不会改写参数。','Not editable in this preset. Lessons do not change your inputs.'));
            guideStatus.scrollIntoView({block:'nearest'});
            return;
        }
        switchTab(key);node.focus();
    }
    const file=select('vg-file',['INCAR','KPOINTS','POSCAR','POTCAR.spec','CHECKLIST.txt'].map(k=>[k,k]));
    file.setAttribute('aria-label',tr('选择预览文件','Choose a file to preview'));
    const output=ref(el('textarea','sc-preview'),'vg-preview');output.readOnly=true;output.spellcheck=false;
    output.setAttribute('aria-label',tr('输入文件预览','Input file preview'));
    const status=ref(el('p','rs-note'),'vg-notice'),meta=ref(el('span','rs-sub'),'vg-meta');
    status.setAttribute('role','status');
    const warning=ref(el('ul','sc-tips'),'vg-warnings');
    const save=btn(tr('保存项目 ZIP','Save project ZIP'),'vg-save',send,'primary');
    actions.prepend(save);
    const exportNote=ref(tip(''),'vg-export-status');
    exportNote.setAttribute('role','status');
    let invalid;
    const fix=btn(tr('定位问题参数','Go to invalid setting'),'vg-fix',()=>{
        if(!invalid)return;
        switchTab(parts.find(p=>p.section.contains(invalid))?.key||'calculation');
        invalid.focus();invalid.scrollIntoView({block:'nearest'});
    },'plain');
    preview.append(row(file,meta),exportNote,status,fix,output,warning,tip(tr('只保存到本机，含 INCAR、KPOINTS、POSCAR、POTCAR.spec 和检查清单。不会修改当前结构或提交计算。','Local ZIP with INCAR, KPOINTS, POSCAR, POTCAR.spec and a checklist. Leaves the structure unchanged and submits no job.')));
    main.append(form,preview);
    const snapshot=sharedGuide.mountInputSnapshot?.({parent:preview,engine:'vasp',english:()=>ui.english,signal});
    let project,suggestion,potentials,potError='',busy=false,scheduled=0,saving=false;
    let potSource='',previous=job.value;
    const profiles=new Map(),specific=['nsw','projection','writeCharge','writeWave','nedos','dosWindow','emin','emax','ediff','smear','meshMode','spacing','sigma','style',
        'symmetry','symprec','phononMethod','phononNfree','displacement',
        'plusU','uMix','dipoleAxis','dipoleX','dipoleY','dipoleZ','restart','locpot','aecharge','elf','optics','optBands','optShift','optNedos',
        'partialCharge','parchgBands','splitBands','waveMatched','dfpt','bulkGap',
        ...groups.flatMap((_,i)=>['uL'+i,'uValue'+i])];
    const label=e=>e.issue?(msg[e.issue]||e.issue)+(e.subject?' · '+e.subject:''):text(e.message);
    function values(){
        const v=Object.fromEntries(Object.entries(nodes).map(([key,n])=>[key,n.type==='checkbox'?n.checked:n.value]));
        return {...v,job:job.value,mesh:mesh.map(n=>n.value),path:path.value,additional:add.value,
            uTable:Object.fromEntries(groups.map((g,i)=>[g.element,{l:v['uL'+i],u:v['uValue'+i]}])),
            mag:Object.fromEntries(groups.map((g,i)=>[g.element,mag[i].value]))};
    }
    function presetFor(name,reset){
        if(!reset)profiles.set(previous,{...values()});
        const saved=reset?null:profiles.get(name),defaults=saved||vaspDefaults(name);
        previous=name;
        for(const [k,n] of Object.entries(nodes)){
            // Reset calculation inputs, not the target binary or its capabilities.
            if(['version','hdf5','wannier90','r2scanPatch'].includes(k) || (!reset && !specific.includes(k)))continue;
            const value=reset && (k==='system'||k==='precision')?initial[k]:defaults[k]??initial[k];
            if(n.type==='checkbox')n.checked=value;
            else n.value=value;
        }
        if(reset){
            for(const n of mag)n.value='';
            for(const n of mesh)n.value=1;
            profiles.delete(name);
            path.value=add.value='';
        }else{
            mesh.forEach((n,i)=>n.value=defaults.mesh[i]);
        }
        switchTab('calculation');render();
    }
    function layout(){
        const name=job.value,md=['nve','nvt'].includes(name),relax=['cell','relax'].includes(name);
        for(const [key,show] of Object.entries({threeD:needsPbc,r2scanPatch:nodes.version.value==='5.4.4',nsw:relax||md,force:relax,temperature:md,dt:md,
            displacement:name==='phonon',isif:name==='cell',pressure:name==='cell',nedos:name==='dos',lmax:name==='bands',sigma:nodes.smear.value!=='-5',
            spacing:nodes.meshMode.value==='spacing'}))labels[key].hidden=!show;
        vibration.hidden=labels.phononMethod.hidden=labels.phononNfree.hidden=name!=='phonon';
        symmetry.hidden=labels.symmetry.hidden=labels.symprec.hidden=!vaspFeatureJobs.symmetry.includes(name);
        dosOptions.hidden=name!=='dos';
        labels.dosWindow.hidden=dosOptions.hidden;
        labels.emin.hidden=labels.emax.hidden=dosOptions.hidden||nodes.dosWindow.value!=='manual';
        const showProperties=vaspFeatureJobs.properties.includes(name);
        seed.hidden=labels.restart.hidden=!vaspFeatureJobs.restart.includes(name);
        const basisOption=nodes.restart.querySelector('option[value="basis"]');
        basisOption.hidden=basisOption.disabled=name!=='cell';
        slab.hidden=labels.dipoleAxis.hidden=!vaspFeatureJobs.dipole.includes(name);
        dipoleOptions.hidden=nodes.dipoleAxis.value==='off';
        uRows.hidden=!nodes.plusU.checked;
        labels.uMix.hidden=name==='bands';
        uBandNote.hidden=name!=='bands';
        for(let i=0;i<groups.length;i++)nodes['uValue'+i].disabled=nodes['uL'+i].value==='-1';
        properties.hidden=!showProperties;propertyNote.hidden=showProperties;
        for(const k of ['optics','elf','aecharge','locpot'])labels[k].hidden=!showProperties;
        optRows.hidden=!nodes.optics.checked;labels.optNedos.hidden=name==='dos';
        responseControls.hidden=labels.partialCharge.hidden=labels.dfpt.hidden=name!=='static';
        partialOptions.hidden=!(name==='static'&&nodes.partialCharge.checked);
        dfptOptions.hidden=!(name==='static'&&nodes.dfpt.checked);
        waveWriteNote.hidden=!(name==='static'&&nodes.partialCharge.checked);
        waveWriteControls.hidden=!waveWriteNote.hidden;
        magRows.hidden=nodes.spin.value!=='2';
        meshRow.hidden=!labels.spacing.hidden;
        pathOptions.hidden=name!=='bands';meshOptions.hidden=!pathOptions.hidden;
        note.textContent=({
            static:tr('固定几何做自洽计算。可保留 CHGCAR 供后续能带使用。','Compute a self-consistent energy at fixed geometry. Keep CHGCAR for a later band path.'),
            relax:tr('固定晶胞，只优化可移动原子。','Keep the cell fixed and relax mobile atoms.'),
            cell:nodes.isif.value==='4'?tr('固定体积，弛豫原子和晶胞形状。外压不会使体积变化。','Relax ions and shape at fixed volume. External pressure will not change the volume.'):
                nodes.isif.value==='8'?tr('固定形状，弛豫原子与体积。外压从 GPa 转成 kbar。','Relax ions and volume at fixed shape. Pressure is converted from GPa to kbar.'):
                tr('允许晶胞形状、体积与原子同时弛豫。外压自动从 GPa 转成 kbar。','Relax volume, shape and positions. Pressure is converted from GPa to kbar.'),
            nvt:tr('固定晶胞，Nosé 控温。SMASS = 0 为起点，按体系复核。','Fixed cell with Nosé thermostat. Review the initial SMASS = 0 choice.'),
            nve:tr('固定晶胞与总能量，SMASS = -3。温度用于初始化。','Microcanonical dynamics with SMASS = -3. Temperature initializes velocities.'),
            dos:tr('请核对静态网格密度和展宽。投影在「自旋与输出」设置。','Check static mesh density and smearing. Set projections in Spin and output.'),
            bands:tr('请在 k 点页输入路径。使用已有电荷密度，适用常规半局域计算。','Enter a path on k points. Requires an existing density for a conventional semilocal calculation.'),
            phonon:tr('用当前晶胞 Γ 点位移计算振动，NWRITE = 3。请选择差分方法与步长。','Compute Γ vibrations in this cell with NWRITE = 3. Choose the stencil and displacement.')
        })[name];
    }
    function showFile(){
        output.value=project?.files.find(f=>f.name===file.value)?.text||'';
        output.scrollTop=0;
        output.scrollLeft=0;
    }
    function clearPlan(){
        snapshot?.update(null);
        project=undefined;meta.textContent='';warning.replaceChildren();warning.hidden=true;
        summary.replaceChildren();setNote(gridNote,'');setNote(summaryHint,'');setNote(phononEstimate,'');
        invalid?.removeAttribute('aria-invalid');invalid=null;fix.hidden=true;
    }
    function showProblem(e){
        const {issue,subject}=e;
        const bounds=subject==='EMIN'||subject==='EMAX';
        let message=label(e);
        if(issue==='extra'&&bounds)message=subject+' · '+tr(
            '请核对附加项中的数值：上下限必须是有限数，且不能相等。',
            'Check Extra tags: bounds must be finite and distinct.');
        if(e.field)invalid=e.field==='extra'?add:e.field==='job'?job:nodes[e.field];
        else if(['extra','duplicate','reserved','fileTag'].includes(issue))invalid=add;
        else if(subject==='NBANDS')invalid=nodes.optics.checked?nodes.optBands:add;
        else if(subject==='CSHIFT')invalid=nodes.optics.checked?nodes.optShift:add;
        else if(subject==='NEDOS'&&nodes.optics.checked&&job.value==='static')invalid=nodes.optNedos;
        else if(issue==='linePairs'||issue==='line')invalid=path;
        else if(issue==='tetra')invalid=nodes.smear;
        else if(/^k[123]$/.test(subject))invalid=mesh[subject.slice(1)-1];
        else if((subject==='NEDOS'&&job.value!=='dos')||(subject==='SIGMA'&&labels.sigma.hidden))invalid=add;
        else invalid=nodes[{'Δk':'spacing',KPOINTS:'style',ISMEAR:'smear',dosWindow:'dosWindow',
            EMIN:'emin',EMAX:'emax',NEDOS:'nedos',SIGMA:'sigma',ENCUT:'encut',EDIFF:'ediff',NELM:'nelm'}[subject]];
        if(invalid){
            invalid.setAttribute('aria-invalid','true');
            fix.hidden=false;
        }
        setNote(status,message,!busy);setNote(summaryHint,message,!busy);
        if(!dosOptions.hidden&&(bounds||subject==='NEDOS'))setNote(gridNote,message,true);
    }
    function render(){
        clearTimeout(scheduled);scheduled=0;
        if(signal.aborted)return;
        checksBefore.update();
        describe(nodes.version.value);
        layout();clearPlan();suggestion=undefined;
        potList.replaceChildren(...(potentials||[]).map((p,i)=>tip((i+1)+'   '+p.family+'  '+p.potential+' · ENMAX '+p.enmax+' eV')));
        checkedFrom.hidden=!potentials;
        checkedFrom.textContent=potentials?tr('已核对文件 ','Checked file ')+potSource:'';
        potName.disabled=pick.disabled=busy;
        forget.disabled=busy||!potentials&&!potError;
        try{
            if(potError)throw Error(potError);
            if(busy)throw Error(tr('正在核对 POTCAR…','Checking POTCAR…'));
            const info=reviewPotentials(groups,potentials,job.value==='cell');
            suggestion=info.suggested;
            setNote(potStatus,info.checked?tr('元素与顺序匹配。建议起始值 ','Order verified. Initial suggestion ')+suggestion+' eV'+
                (job.value==='cell'?' (1.3 × ENMAX)':' (max ENMAX)'):msg.unverified);
            project=buildVaspProject(frame,values(),basis,potentials);
            describeOutputs();
            const v=project.vibration;
            if(v){
                const count=v.upperBound?tr('最多 ','At most ')+v.displacements:v.displacements;
                setNote(phononEstimate,tr(
                    count+' 个位移构型（不含未位移参考），'+v.directions+' 个笛卡尔分量，POTIM = '+v.potim+' Å。'+(v.upperBound?'是否由对称性约简以 OUTCAR 为准。':'不使用对称性减少位移。'),
                    count+' displaced configurations (excluding the undisplaced reference); '+v.directions+' Cartesian directions, POTIM = '+v.potim+' Å. '+(v.upperBound?'Check symmetry reductions in OUTCAR.':'Displacements are not reduced by symmetry.')));
            }
            snapshot?.update(project.files);
            meta.textContent=(project.k.mesh?project.k.mesh.join(' × '):project.k.points+' k')+'   ·   '+
                tr('有约束 ','Constrained ')+project.fixed+' / '+frame.atoms.length;
            for(const value of project.warnings)warning.append(el('li','',msg[value]||text(value)));
            const compatibility=project.compatibility;
            if(compatibility?.unchecked?.length)
                warning.append(el('li','',tr('待核对标签：','Verify tags: ')+compatibility.unchecked.join(', ')));
            for(const {name,status:state} of compatibility?.dependencies||[]){
                const statusText=capabilities.find(([id])=>id===state)?.[1] || capabilities[0][1];
                if(state!=='yes' && !['HDF5','Wannier90'].includes(name))warning.append(el('li','',name+' · '+statusText));
            }
            setNote(exportNote,typeof api?.archive!=='function'?tr('此入口未提供本机 ZIP 保存。','Local ZIP export is unavailable from this entry.'):
                info.checked?tr('可保存到本机 · 已核对势文件顺序，ZIP 不含势文件正文。','Local export ready · Potential order checked. No potential data in the ZIP.'):
                tr('可保存到本机 · 仅提供 POTCAR.spec 占位清单。','Local export ready · POTCAR.spec lists placeholders only.'),typeof api?.archive!=='function');
            setNote(status,'');
        }catch(e){
            clearPlan();
            setNote(exportNote,busy?'':tr('已阻止导出，请先修正下列问题。','Export blocked. Resolve the issue below.'),!busy);
            if(!suggestion && (potentials || potError || busy))setNote(potStatus,label(e),!busy);
            showProblem(e);
        }
        recommend.disabled=!suggestion;save.disabled=!project || busy || saving || typeof api?.archive!=='function';warning.hidden=!warning.childElementCount;
        showFile();
    }
    function edit(){
        save.disabled=true;
        if(frame.atoms.length<2500){render();return;}
        layout();clearPlan();showFile();setNote(status,'');
        const checking=tr('正在校验…','Checking…');
        setNote(exportNote,checking);setNote(summaryHint,checking);
        clearTimeout(scheduled);scheduled=setTimeout(render,220);
    }
    async function checkFile(local){
        if(!allowPotentialRead || busy || (!local && !canReadFolder))return;
        busy=fetch.disabled=true;potError='';potentials=undefined;render();
        try{
            if(local && local.size>32*1024*1024)throw Error(tr('POTCAR 超过 32 MiB。','POTCAR exceeds 32 MiB.'));
            const raw=local?await local.text():await readScienceFile(api,api.folder,potName.value,signal,{limit:32*1024*1024});
            signal.throwIfAborted();potentials=potcarInfo(raw);
            potSource=local?tr('本机 · ','Local · ')+local.name:potName.value;
        }catch(e){potError=label(e);}
        finally{busy=fetch.disabled=false;render();choose.value='';}
    }
    async function send(){
        if(!project || busy || saving || typeof api?.archive!=='function')return;
        const current=project;
        saving=save.disabled=form.inert=true;
        try{
            const reply=await api.archive((baseName||'structure')+'-vasp-'+job.value+'.zip',current.files,'vasp');
            if(!signal.aborted)setNote(status,reply?.cancelled?tr('已取消。','Cancelled.'):tr('已保存本机 ZIP。运行前请补齐所需文件。','Local ZIP saved. Supply the required files before running.'));
        }catch(e){if(!signal.aborted)setNote(status,text(e.message),true);}
        finally{saving=form.inert=false;save.disabled=!project||busy;}
    }
    for(const node of [...Object.values(nodes),...mesh,...mag,path,add])
        node.addEventListener(node.tagName==='SELECT'||node.type==='checkbox'?'change':'input',edit);
    job.onchange=()=>presetFor(job.value,false);
    file.onchange=showFile;
    choose.onchange=()=>{if(choose.files[0])void checkFile(choose.files[0]);};
    potName.oninput=()=>{
        if(busy || !potentials && !potError)return;
        potentials=undefined;potError='';potSource='';render();
    };
    signal.addEventListener('abort',()=>{clearTimeout(scheduled);guide.close();snapshot?.dispose();},{once:true});
    switchTab('calculation');render();panel.showModal();
    return panel;
}
